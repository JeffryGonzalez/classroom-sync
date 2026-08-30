"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getWorkspaceRoot = getWorkspaceRoot;
exports.toRelativePath = toRelativePath;
exports.toAbsolutePath = toAbsolutePath;
exports.walkDir = walkDir;
exports.walkDirGitAware = walkDirGitAware;
exports.zipDirectory = zipDirectory;
exports.previewZipDiff = previewZipDiff;
exports.extractZip = extractZip;
exports.writeIncomingDirectory = writeIncomingDirectory;
exports.slugify = slugify;
exports.writeIncomingFile = writeIncomingFile;
const vscode = __importStar(require("vscode"));
const fs = __importStar(require("fs/promises"));
const path = __importStar(require("path"));
const child_process_1 = require("child_process");
const jszip_1 = __importDefault(require("jszip"));
function getWorkspaceRoot() {
    const folders = vscode.workspace.workspaceFolders;
    if (!folders || folders.length === 0) {
        throw new Error('No workspace folder is open.');
    }
    return folders[0].uri.fsPath;
}
function toRelativePath(absolutePath) {
    const root = getWorkspaceRoot();
    return path.relative(root, absolutePath).replace(/\\/g, '/');
}
function toAbsolutePath(relativePath) {
    return path.join(getWorkspaceRoot(), relativePath);
}
/**
 * Recursively walk a directory and return all file paths relative to `baseDir`.
 */
async function walkDir(dir, baseDir = dir) {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const results = [];
    for (const entry of entries) {
        const abs = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            results.push(...await walkDir(abs, baseDir));
        }
        else if (entry.isFile()) {
            const stat = await fs.stat(abs);
            results.push({
                relativePath: path.relative(baseDir, abs).replace(/\\/g, '/'),
                absolutePath: abs,
                mtime: stat.mtimeMs,
            });
        }
    }
    return results;
}
/**
 * Walk a directory using `git ls-files` so .gitignore rules are respected.
 * Falls back to the plain walkDir if git isn't available or the dir isn't a repo.
 */
async function walkDirGitAware(dir, baseDir = dir) {
    try {
        const files = await gitLsFiles(dir);
        const results = [];
        for (const relPath of files) {
            const abs = path.join(dir, relPath);
            // When called on a subdirectory, make paths relative to baseDir
            const relativePath = path.relative(baseDir, abs).replace(/\\/g, '/');
            try {
                const stat = await fs.stat(abs);
                results.push({ relativePath, absolutePath: abs, mtime: stat.mtimeMs });
            }
            catch {
                // File listed by git but missing on disk (deleted but staged) — skip
            }
        }
        return results;
    }
    catch {
        // git not available or not a repo — fall back
        return walkDir(dir, baseDir);
    }
}
/**
 * Run `git ls-files` to get tracked + untracked-but-not-ignored files,
 * relative to the given directory.
 */
function gitLsFiles(cwd) {
    return new Promise((resolve, reject) => {
        (0, child_process_1.execFile)('git', ['ls-files', '--cached', '--others', '--exclude-standard'], { cwd, maxBuffer: 10 * 1024 * 1024 }, (err, stdout) => {
            if (err) {
                reject(err);
                return;
            }
            const files = stdout.split('\n').filter(line => line.length > 0);
            resolve(files);
        });
    });
}
/**
 * Build a zip buffer from all files under `dirPath`.
 */
async function zipDirectory(dirPath) {
    const zip = new jszip_1.default();
    const files = await walkDirGitAware(dirPath);
    for (const file of files) {
        const content = await fs.readFile(file.absolutePath);
        zip.file(file.relativePath, content);
    }
    return zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
}
/**
 * Extract a zip buffer into `targetDir`, returning a summary of what changed.
 * Existing files are overwritten; files not in the zip are deleted if `deleteExtras` is true.
 *
 * Returns counts for display in the confirmation dialog.
 */
async function previewZipDiff(zipBuffer, targetDir) {
    const zip = await jszip_1.default.loadAsync(zipBuffer);
    const incomingPaths = new Set(Object.keys(zip.files).filter(k => !zip.files[k].dir));
    // Files currently on disk
    let existing = [];
    try {
        const walked = await walkDir(targetDir);
        existing = walked.map(f => f.relativePath);
    }
    catch {
        // Directory doesn't exist yet — all incoming files are new
    }
    const existingSet = new Set(existing);
    const toAdd = [...incomingPaths].filter(p => !existingSet.has(p));
    const toUpdate = [...incomingPaths].filter(p => existingSet.has(p));
    const toDelete = existing.filter(p => !incomingPaths.has(p));
    return { toAdd, toUpdate, toDelete };
}
async function extractZip(zipBuffer, targetDir, deleteExtras) {
    const zip = await jszip_1.default.loadAsync(zipBuffer);
    await fs.mkdir(targetDir, { recursive: true });
    if (deleteExtras) {
        const diff = await previewZipDiff(zipBuffer, targetDir);
        for (const rel of diff.toDelete) {
            await fs.rm(path.join(targetDir, rel), { force: true });
        }
    }
    for (const [relativePath, zipEntry] of Object.entries(zip.files)) {
        if (zipEntry.dir) {
            continue;
        }
        const dest = path.join(targetDir, relativePath);
        await fs.mkdir(path.dirname(dest), { recursive: true });
        const content = await zipEntry.async('nodebuffer');
        await fs.writeFile(dest, content);
    }
}
/**
 * Write an incoming pushed directory to <workspace>/<relativePath>, but only
 * if that directory does not already exist. Existing student directories are
 * never touched or diffed — the student renames or deletes theirs if they
 * want the instructor's copy.
 *
 * Returns the absolute destination and whether anything was written.
 */
async function writeIncomingDirectory(relativePath, zipBuffer) {
    const root = getWorkspaceRoot();
    const dest = path.resolve(root, relativePath);
    // Prevent path traversal — the destination must stay inside the workspace,
    // and must not be the workspace root itself.
    if (dest === root || !dest.startsWith(root + path.sep)) {
        throw new Error(`Refusing to write outside the workspace: ${relativePath}`);
    }
    try {
        await fs.access(dest);
        return { dest, written: false };
    }
    catch {
        // Doesn't exist — safe to write
    }
    await extractZip(zipBuffer, dest, /* deleteExtras */ false);
    return { dest, written: true };
}
/**
 * Convert a filename to a slug suitable for use as a directory name.
 * e.g. "Lab 1 - Setup.pdf" → "lab-1---setup-pdf"
 */
function slugify(filename) {
    return filename
        .toLowerCase()
        .replace(/\./g, '-')
        .replace(/[^a-z0-9-]/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '');
}
/**
 * Write an incoming pushed file to /incoming/<slug>/<filename>,
 * versioning any existing file with a timestamp suffix.
 */
async function writeIncomingFile(filename, content) {
    const root = getWorkspaceRoot();
    const slug = slugify(filename);
    const dir = path.join(root, 'incoming', slug);
    await fs.mkdir(dir, { recursive: true });
    const dest = path.join(dir, filename);
    // If file already exists, rename it with a timestamp before writing new one
    try {
        await fs.access(dest);
        const ext = path.extname(filename);
        const base = path.basename(filename, ext);
        const ts = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
        const archived = path.join(dir, `${base}-${ts}${ext}`);
        await fs.rename(dest, archived);
    }
    catch {
        // File didn't exist — nothing to archive
    }
    await fs.writeFile(dest, content);
    return dest;
}
//# sourceMappingURL=fileUtils.js.map