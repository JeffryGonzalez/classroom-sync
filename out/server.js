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
exports.isRunning = isRunning;
exports.startServer = startServer;
exports.stopServer = stopServer;
const vscode = __importStar(require("vscode"));
const http = __importStar(require("http"));
const fs = __importStar(require("fs/promises"));
const express_1 = __importDefault(require("express"));
const config_1 = require("./config");
const fileUtils_1 = require("./fileUtils");
const logger_1 = require("./logger");
let httpServer = null;
function isRunning() {
    return httpServer !== null;
}
/**
 * Probes localhost:<port> with our auth token to detect a Classroom Sync
 * server already running in another VS Code window. Returns true only on a
 * 200 response — anything else (refused, timeout, 401, unrelated server) is
 * left for the bind step to surface.
 */
function probeExistingServer(port, token) {
    return new Promise(resolve => {
        const req = http.request({
            hostname: '127.0.0.1',
            port,
            path: '/files',
            method: 'GET',
            headers: token ? { 'x-sync-token': token } : {},
            timeout: 1000,
        }, res => {
            res.resume();
            resolve(res.statusCode === 200);
        });
        req.on('error', () => resolve(false));
        req.on('timeout', () => {
            req.destroy();
            resolve(false);
        });
        req.end();
    });
}
async function startServer(onStatusChange) {
    if (httpServer) {
        vscode.window.showWarningMessage('Classroom Sync server is already running.');
        return;
    }
    const probePort = (0, config_1.getPort)();
    if (await probeExistingServer(probePort, (0, config_1.getToken)())) {
        vscode.window.showInformationMessage(`Classroom Sync server is already running on port ${probePort} (another VS Code window). Skipping start.`);
        return;
    }
    const app = (0, express_1.default)();
    const token = (0, config_1.getToken)();
    const root = (0, fileUtils_1.getWorkspaceRoot)();
    // --- Auth middleware ---
    app.use((req, res, next) => {
        if (token && req.headers['x-sync-token'] !== token) {
            const ip = req.socket.remoteAddress ?? 'unknown';
            (0, logger_1.logActivity)(ip, 'DENIED', `${req.method} ${req.path}`);
            res.status(401).json({ error: 'Unauthorized' });
            return;
        }
        next();
    });
    // Raw body parsers for the push endpoints
    app.use('/push', express_1.default.raw({ type: '*/*', limit: '50mb' }));
    app.use('/push-dir', express_1.default.raw({ type: '*/*', limit: '100mb' }));
    // GET /files — manifest of all workspace files
    app.get('/files', async (req, res) => {
        try {
            const ip = req.socket.remoteAddress ?? 'unknown';
            const files = await (0, fileUtils_1.walkDirGitAware)(root);
            (0, logger_1.logActivity)(ip, 'MANIFEST', '(browsing file list)');
            res.json(files.map(f => ({
                path: f.relativePath,
                mtime: f.mtime,
            })));
        }
        catch (err) {
            res.status(500).json({ error: String(err) });
        }
    });
    // GET /files/* — contents of a single file
    app.get('/files/*', async (req, res) => {
        try {
            const relativePath = req.params[0];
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
            (0, logger_1.logActivity)(ip, 'SYNC FILE', relativePath);
            res.setHeader('Content-Type', 'application/octet-stream');
            res.send(content);
        }
        catch (err) {
            res.status(404).json({ error: String(err) });
        }
    });
    // GET /dir/* — zip of a directory
    app.get('/dir/*', async (req, res) => {
        try {
            const relativePath = req.params[0] ?? '';
            const abs = require('path').resolve(root, relativePath);
            if (!abs.startsWith(root)) {
                res.status(403).json({ error: 'Forbidden' });
                return;
            }
            const ip = req.socket.remoteAddress ?? 'unknown';
            const zipBuffer = await (0, fileUtils_1.zipDirectory)(abs);
            (0, logger_1.logActivity)(ip, 'SYNC DIR', relativePath || '(workspace root)');
            res.setHeader('Content-Type', 'application/zip');
            res.setHeader('Content-Disposition', 'attachment; filename="sync.zip"');
            res.send(zipBuffer);
        }
        catch (err) {
            res.status(500).json({ error: String(err) });
        }
    });
    // POST /push — instructor pushes a file to a student
    app.post('/push/:filename', async (req, res) => {
        try {
            const { filename } = req.params;
            const content = req.body;
            const dest = await (0, fileUtils_1.writeIncomingFile)(filename, content);
            // Notify the student in VS Code
            const rel = require('path').relative(root, dest);
            vscode.window.showInformationMessage(`Instructor pushed a file: ${rel}`, 'Show File').then(choice => {
                if (choice === 'Show File') {
                    vscode.commands.executeCommand('vscode.open', vscode.Uri.file(dest));
                }
            });
            res.json({ ok: true, path: rel });
        }
        catch (err) {
            res.status(500).json({ error: String(err) });
        }
    });
    // POST /push-dir/:relativePath — instructor pushes a whole directory to a
    // student. Never overwrites: if the student already has that directory the
    // push is reported as skipped and nothing on disk is touched.
    app.post('/push-dir/:relativePath', async (req, res) => {
        try {
            const { relativePath } = req.params;
            const zipBuffer = req.body;
            const { dest, written } = await (0, fileUtils_1.writeIncomingDirectory)(relativePath, zipBuffer);
            const rel = require('path').relative(root, dest);
            if (!written) {
                res.json({ ok: true, written: false, path: rel });
                return;
            }
            vscode.window.showInformationMessage(`Instructor pushed a folder: ${rel}`, 'Show Folder').then(choice => {
                if (choice === 'Show Folder') {
                    vscode.commands.executeCommand('revealInExplorer', vscode.Uri.file(dest));
                }
            });
            res.json({ ok: true, written: true, path: rel });
        }
        catch (err) {
            res.status(500).json({ error: String(err) });
        }
    });
    const port = (0, config_1.getPort)();
    httpServer = http.createServer(app);
    await new Promise((resolve, reject) => {
        httpServer.listen(port, '0.0.0.0', () => resolve());
        httpServer.once('error', reject);
    });
    onStatusChange(true);
    vscode.window.showInformationMessage(`Classroom Sync server started on port ${port}.`);
}
async function stopServer(onStatusChange) {
    if (!httpServer) {
        vscode.window.showWarningMessage('Classroom Sync server is not running.');
        return;
    }
    await new Promise((resolve, reject) => {
        httpServer.close(err => (err ? reject(err) : resolve()));
    });
    httpServer = null;
    onStatusChange(false);
    vscode.window.showInformationMessage('Classroom Sync server stopped.');
}
//# sourceMappingURL=server.js.map