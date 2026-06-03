const fs = require('fs/promises');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const express = require('express');
const JSZip = require('jszip');
const ignore = require('ignore');

const DEFAULT_ROOT = 'C:\\Users\\Student\\class';
const DEFAULT_PORT = 3000;
const DEFAULT_IGNORES = ['.git', '.git/', '.svn/', '.DS_Store', 'Thumbs.db'];

const root = path.resolve(process.env.CLASS_ROOT || DEFAULT_ROOT);
const port = parseInt(process.env.PORT || `${DEFAULT_PORT}`, 10);
const bindHost = process.env.BIND_HOST || '0.0.0.0';
const hostIpOverride = process.env.HOST_IP || '';
const token = process.env.TOKEN || '';
const authMode = (process.env.AUTH_MODE || (token ? 'token' : 'none')).toLowerCase();
const extraIgnore = (process.env.EXTRA_IGNORE || '')
    .split(',')
    .map(pattern => pattern.trim())
    .filter(Boolean);

function normalizeToPosix(p) {
    return p.replace(/\\/g, '/');
}

function assertInsideRoot(candidate) {
    const rel = path.relative(root, candidate);
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
        throw new Error(`Forbidden path: ${candidate}`);
    }
}

function resolveRelative(relativePath) {
    const candidate = path.resolve(root, relativePath);
    assertInsideRoot(candidate);
    return candidate;
}

function hashContent(content) {
    return crypto.createHash('sha256').update(content).digest('hex');
}

async function readGitignorePatterns() {
    const gitignorePath = path.join(root, '.gitignore');
    try {
        const content = await fs.readFile(gitignorePath, 'utf8');
        return content
            .split(/\r?\n/)
            .map(line => line.trim())
            .filter(line => line && !line.startsWith('#'));
    } catch {
        return [];
    }
}

async function createIgnoreFilter() {
    const gitignorePatterns = await readGitignorePatterns();
    return ignore().add([...DEFAULT_IGNORES, ...gitignorePatterns, ...extraIgnore]);
}

async function buildManifest() {
    const ig = await createIgnoreFilter();
    const directories = [];
    const files = [];

    async function walk(currentRelative = '') {
        const currentAbsolute = resolveRelative(currentRelative);
        const entries = await fs.readdir(currentAbsolute, { withFileTypes: true });

        for (const entry of entries) {
            const entryRelative = currentRelative
                ? `${currentRelative}/${entry.name}`
                : entry.name;
            const normalizedRelative = normalizeToPosix(entryRelative);
            const ignoreProbe = entry.isDirectory()
                ? `${normalizedRelative}/`
                : normalizedRelative;

            if (ig.ignores(normalizedRelative) || ig.ignores(ignoreProbe)) {
                continue;
            }

            const entryAbsolute = path.join(currentAbsolute, entry.name);
            assertInsideRoot(entryAbsolute);

            if (entry.isDirectory()) {
                directories.push({ path: normalizedRelative });
                await walk(normalizedRelative);
                continue;
            }

            if (entry.isFile()) {
                const content = await fs.readFile(entryAbsolute);
                const stat = await fs.stat(entryAbsolute);
                files.push({
                    path: normalizedRelative,
                    mtime: stat.mtimeMs,
                    size: stat.size,
                    hash: hashContent(content),
                });
            }
        }
    }

    await walk('');
    directories.sort((a, b) => a.path.localeCompare(b.path));
    files.sort((a, b) => a.path.localeCompare(b.path));

    return { directories, files };
}

async function zipDirectory(relativePath) {
    const manifest = await buildManifest();
    const prefix = normalizeToPosix(relativePath).replace(/\/+$/, '');
    const zip = new JSZip();

    for (const file of manifest.files) {
        if (prefix && !(file.path === prefix || file.path.startsWith(`${prefix}/`))) {
            continue;
        }

        const localRelative = prefix
            ? file.path.slice(prefix.length).replace(/^\/+/, '')
            : file.path;
        const abs = resolveRelative(file.path);
        const content = await fs.readFile(abs);
        zip.file(localRelative, content);
    }

    return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}

function privateIpCandidates() {
    const results = new Set();
    const nets = os.networkInterfaces();

    for (const addrs of Object.values(nets)) {
        for (const address of addrs || []) {
            if (address.family !== 'IPv4' || address.internal) {
                continue;
            }
            if (
                address.address.startsWith('10.') ||
                address.address.startsWith('192.168.') ||
                /^172\.(1[6-9]|2\d|3[0-1])\./.test(address.address)
            ) {
                results.add(address.address);
            }
        }
    }

    return [...results];
}

async function ensureRootExists() {
    const stat = await fs.stat(root);
    if (!stat.isDirectory()) {
        throw new Error(`CLASS_ROOT is not a directory: ${root}`);
    }
}

const app = express();

app.use((req, res, next) => {
    if (authMode === 'token') {
        if (!token) {
            res.status(500).json({ error: 'Server misconfigured: TOKEN is required in token auth mode.' });
            return;
        }
        if (req.headers['x-sync-token'] !== token) {
            res.status(401).json({ error: 'Unauthorized' });
            return;
        }
    }
    next();
});

app.get('/health', (_req, res) => {
    res.json({ ok: true, authMode, root });
});

app.get('/manifest', async (_req, res) => {
    try {
        const manifest = await buildManifest();
        res.json(manifest);
    } catch (error) {
        res.status(500).json({ error: String(error) });
    }
});

app.get('/files/*', async (req, res) => {
    try {
        const relativePath = req.params[0];
        if (!relativePath) {
            res.status(400).json({ error: 'Path required' });
            return;
        }
        const absolutePath = resolveRelative(relativePath);
        const content = await fs.readFile(absolutePath);
        res.setHeader('Content-Type', 'application/octet-stream');
        res.send(content);
    } catch (error) {
        res.status(404).json({ error: String(error) });
    }
});

app.get('/dir/*', async (req, res) => {
    try {
        const relativePath = req.params[0] || '';
        resolveRelative(relativePath);
        const zipBuffer = await zipDirectory(relativePath);
        res.setHeader('Content-Type', 'application/zip');
        res.setHeader('Content-Disposition', 'attachment; filename="sync.zip"');
        res.send(zipBuffer);
    } catch (error) {
        res.status(500).json({ error: String(error) });
    }
});

async function start() {
    await ensureRootExists();
    app.listen(port, bindHost, () => {
        const candidates = hostIpOverride ? [hostIpOverride] : privateIpCandidates();
        const urls = candidates.length > 0
            ? candidates.map(ip => `http://${ip}:${port}`)
            : [`http://${bindHost}:${port}`];

        console.log('Classroom Sync standalone server is running.');
        console.log(`Serving class root: ${root}`);
        console.log(`Auth mode: ${authMode}`);
        if (authMode === 'none') {
            console.log('Warning: authMode=none, requests are unauthenticated.');
        }
        console.log('Share one of these URLs with students:');
        for (const url of urls) {
            console.log(`  ${url}`);
        }
    });
}

start().catch(error => {
    console.error(`Failed to start server: ${String(error)}`);
    process.exit(1);
});
