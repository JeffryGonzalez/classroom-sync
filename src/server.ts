import * as vscode from 'vscode';
import * as http from 'http';
import * as fs from 'fs/promises';
import express, { Request, Response, NextFunction } from 'express';
import { getPort, getToken } from './config';
import {
    getWorkspaceRoot,
    walkDirGitAware,
    zipDirectory,
    writeIncomingFile,
    writeIncomingDirectory,
} from './fileUtils';
import { logActivity } from './logger';

let httpServer: http.Server | null = null;

export function isRunning(): boolean {
    return httpServer !== null;
}

/**
 * Probes localhost:<port> with our auth token to detect a Classroom Sync
 * server already running in another VS Code window. Returns true only on a
 * 200 response — anything else (refused, timeout, 401, unrelated server) is
 * left for the bind step to surface.
 */
function probeExistingServer(port: number, token: string): Promise<boolean> {
    return new Promise(resolve => {
        const req = http.request(
            {
                hostname: '127.0.0.1',
                port,
                path: '/files',
                method: 'GET',
                headers: token ? { 'x-sync-token': token } : {},
                timeout: 1000,
            },
            res => {
                res.resume();
                resolve(res.statusCode === 200);
            }
        );
        req.on('error', () => resolve(false));
        req.on('timeout', () => {
            req.destroy();
            resolve(false);
        });
        req.end();
    });
}

export async function startServer(
    onStatusChange: (running: boolean) => void
): Promise<void> {
    if (httpServer) {
        vscode.window.showWarningMessage('Classroom Sync server is already running.');
        return;
    }

    const probePort = getPort();
    if (await probeExistingServer(probePort, getToken())) {
        vscode.window.showInformationMessage(
            `Classroom Sync server is already running on port ${probePort} (another VS Code window). Skipping start.`
        );
        return;
    }

    const app = express();
    const token = getToken();
    const root = getWorkspaceRoot();

    // --- Auth middleware ---
    app.use((req: Request, res: Response, next: NextFunction) => {
        if (token && req.headers['x-sync-token'] !== token) {
            const ip = req.socket.remoteAddress ?? 'unknown';
            logActivity(ip, 'DENIED', `${req.method} ${req.path}`);
            res.status(401).json({ error: 'Unauthorized' });
            return;
        }
        next();
    });

    // Raw body parsers for the push endpoints
    app.use('/push', express.raw({ type: '*/*', limit: '50mb' }));
    app.use('/push-dir', express.raw({ type: '*/*', limit: '100mb' }));

    // GET /files — manifest of all workspace files
    app.get('/files', async (req: Request, res: Response) => {
        try {
            const ip = req.socket.remoteAddress ?? 'unknown';
            const files = await walkDirGitAware(root);
            logActivity(ip, 'MANIFEST', '(browsing file list)');
            res.json(files.map(f => ({
                path: f.relativePath,
                mtime: f.mtime,
            })));
        } catch (err) {
            res.status(500).json({ error: String(err) });
        }
    });

    // GET /files/* — contents of a single file
    app.get('/files/*', async (req: Request, res: Response) => {
        try {
            const relativePath = (req.params as Record<string, string>)[0];
            if (!relativePath) {
                res.status(400).json({ error: 'Path required' });
                return;
            }
            // Prevent path traversal
            const abs = require('path').resolve(root, relativePath);
            if (!abs.startsWith(root)) {
                res.status(403).json({ error: 'Forbidden' });
                return;
            }
            const ip = req.socket.remoteAddress ?? 'unknown';
            const content = await fs.readFile(abs);
            logActivity(ip, 'SYNC FILE', relativePath);
            res.setHeader('Content-Type', 'application/octet-stream');
            res.send(content);
        } catch (err) {
            res.status(404).json({ error: String(err) });
        }
    });

    // GET /dir/* — zip of a directory
    app.get('/dir/*', async (req: Request, res: Response) => {
        try {
            const relativePath = (req.params as Record<string, string>)[0] ?? '';
            const abs = require('path').resolve(root, relativePath);
            if (!abs.startsWith(root)) {
                res.status(403).json({ error: 'Forbidden' });
                return;
            }
            const ip = req.socket.remoteAddress ?? 'unknown';
            const zipBuffer = await zipDirectory(abs);
            logActivity(ip, 'SYNC DIR', relativePath || '(workspace root)');
            res.setHeader('Content-Type', 'application/zip');
            res.setHeader('Content-Disposition', 'attachment; filename="sync.zip"');
            res.send(zipBuffer);
        } catch (err) {
            res.status(500).json({ error: String(err) });
        }
    });

    // POST /push — instructor pushes a file to a student
    app.post('/push/:filename', async (req: Request, res: Response) => {
        try {
            const { filename } = req.params;
            const content = req.body as Buffer;
            const dest = await writeIncomingFile(filename, content);

            // Notify the student in VS Code
            const rel = require('path').relative(root, dest);
            vscode.window.showInformationMessage(
                `Instructor pushed a file: ${rel}`,
                'Show File'
            ).then(choice => {
                if (choice === 'Show File') {
                    vscode.commands.executeCommand(
                        'vscode.open',
                        vscode.Uri.file(dest)
                    );
                }
            });

            res.json({ ok: true, path: rel });
        } catch (err) {
            res.status(500).json({ error: String(err) });
        }
    });

    // POST /push-dir/:relativePath — instructor pushes a whole directory to a
    // student. Never overwrites: if the student already has that directory the
    // push is reported as skipped and nothing on disk is touched.
    app.post('/push-dir/:relativePath', async (req: Request, res: Response) => {
        try {
            const { relativePath } = req.params;
            const zipBuffer = req.body as Buffer;
            const { dest, written } = await writeIncomingDirectory(relativePath, zipBuffer);
            const rel = require('path').relative(root, dest);

            if (!written) {
                res.json({ ok: true, written: false, path: rel });
                return;
            }

            vscode.window.showInformationMessage(
                `Instructor pushed a folder: ${rel}`,
                'Show Folder'
            ).then(choice => {
                if (choice === 'Show Folder') {
                    vscode.commands.executeCommand(
                        'revealInExplorer',
                        vscode.Uri.file(dest)
                    );
                }
            });

            res.json({ ok: true, written: true, path: rel });
        } catch (err) {
            res.status(500).json({ error: String(err) });
        }
    });

    const port = getPort();
    httpServer = http.createServer(app);

    await new Promise<void>((resolve, reject) => {
        httpServer!.listen(port, '0.0.0.0', () => resolve());
        httpServer!.once('error', reject);
    });

    onStatusChange(true);
    vscode.window.showInformationMessage(
        `Classroom Sync server started on port ${port}.`
    );
}

export async function stopServer(
    onStatusChange: (running: boolean) => void
): Promise<void> {
    if (!httpServer) {
        vscode.window.showWarningMessage('Classroom Sync server is not running.');
        return;
    }

    await new Promise<void>((resolve, reject) => {
        httpServer!.close(err => (err ? reject(err) : resolve()));
    });

    httpServer = null;
    onStatusChange(false);
    vscode.window.showInformationMessage('Classroom Sync server stopped.');
}
