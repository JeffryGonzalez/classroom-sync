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
Object.defineProperty(exports, "__esModule", { value: true });
exports.registerInstructorDiffProvider = registerInstructorDiffProvider;
exports.syncFile = syncFile;
exports.syncDirectory = syncDirectory;
exports.browseInstructorFiles = browseInstructorFiles;
exports.compareWithInstructor = compareWithInstructor;
const vscode = __importStar(require("vscode"));
const fs = __importStar(require("fs/promises"));
const path = __importStar(require("path"));
const crypto = __importStar(require("crypto"));
const http = __importStar(require("http"));
const config_1 = require("./config");
const fileUtils_1 = require("./fileUtils");
const INSTRUCTOR_DIFF_SCHEME = 'classroom-sync-instructor';
class InstructorDiffProvider {
    emitter = new vscode.EventEmitter();
    onDidChange = this.emitter.event;
    docs = new Map();
    upsert(relativePath, content) {
        const id = crypto.randomUUID();
        const uri = vscode.Uri.parse(`${INSTRUCTOR_DIFF_SCHEME}:/${encodeURIComponent(relativePath)}?id=${id}`);
        this.docs.set(uri.toString(), content);
        this.emitter.fire(uri);
        return uri;
    }
    provideTextDocumentContent(uri) {
        return this.docs.get(uri.toString()) ?? '';
    }
}
let diffProvider = null;
function registerInstructorDiffProvider(context) {
    if (diffProvider) {
        return;
    }
    diffProvider = new InstructorDiffProvider();
    context.subscriptions.push(vscode.workspace.registerTextDocumentContentProvider(INSTRUCTOR_DIFF_SCHEME, diffProvider));
}
function buildHeaders() {
    if ((0, config_1.getAuthMode)() === 'token') {
        const token = (0, config_1.getToken)();
        if (!token) {
            throw new Error('Auth mode is token, but no token is configured.');
        }
        return { 'x-sync-token': token };
    }
    return {};
}
function fetchRaw(url) {
    return new Promise((resolve, reject) => {
        const req = http.get(url, { headers: buildHeaders() }, res => {
            if (res.statusCode !== 200) {
                reject(new Error(`HTTP ${res.statusCode} from ${url}`));
                return;
            }
            const chunks = [];
            res.on('data', (c) => chunks.push(c));
            res.on('end', () => resolve(Buffer.concat(chunks)));
        });
        req.on('error', reject);
    });
}
async function fetchJson(url) {
    const buf = await fetchRaw(url);
    return JSON.parse(buf.toString('utf8'));
}
function ensureConnected(base) {
    if (!base || base === 'http://:3000') {
        throw new Error('No instructor connection configured. Run "Classroom Sync: Connect to Instructor" first.');
    }
}
async function confirmSync(detail) {
    if ((0, config_1.getAlwaysAllowSync)()) {
        return true;
    }
    const answer = await vscode.window.showWarningMessage('Sync from Instructor', { modal: true, detail }, 'Sync', 'Always Allow', 'Cancel');
    if (answer === 'Always Allow') {
        await (0, config_1.setAlwaysAllowSync)(true);
        return true;
    }
    return answer === 'Sync';
}
async function syncFileByRelativePath(relativePath) {
    const base = (0, config_1.getInstructorBaseUrl)();
    ensureConnected(base);
    const url = `${base}/files/${encodeURIComponent(relativePath)}`;
    const content = await fetchRaw(url);
    const dest = (0, fileUtils_1.toAbsolutePath)(relativePath);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.writeFile(dest, content);
}
async function syncDirectoryByRelativePath(relativePath) {
    const base = (0, config_1.getInstructorBaseUrl)();
    ensureConnected(base);
    const label = relativePath || '(class root)';
    await vscode.window.withProgress({
        location: vscode.ProgressLocation.Notification,
        title: `Fetching instructor directory for ${label}…`,
    }, async () => {
        const url = `${base}/dir/${encodeURIComponent(relativePath)}`;
        const zipBuffer = await fetchRaw(url);
        const localDir = (0, fileUtils_1.toAbsolutePath)(relativePath);
        const diff = await (0, fileUtils_1.previewZipDiff)(zipBuffer, localDir);
        const lines = [];
        if (diff.toAdd.length) {
            lines.push(`Add ${diff.toAdd.length} file(s)`);
        }
        if (diff.toUpdate.length) {
            lines.push(`Update ${diff.toUpdate.length} file(s)`);
        }
        if (diff.toDelete.length) {
            lines.push(`Delete ${diff.toDelete.length} file(s)`);
        }
        if (!lines.length) {
            vscode.window.showInformationMessage(`${label} is already up to date.`);
            return;
        }
        const detail = `Syncing "${label}" will:\n  • ${lines.join('\n  • ')}`;
        const confirmed = await confirmSync(detail);
        if (!confirmed) {
            return;
        }
        await (0, fileUtils_1.extractZip)(zipBuffer, localDir, diff.toDelete.length > 0);
        vscode.window.showInformationMessage(`Synced: ${label}`);
    });
}
async function syncFile(uri) {
    const relativePath = (0, fileUtils_1.toRelativePath)(uri.fsPath);
    const confirmed = await confirmSync(`This will overwrite your local copy of:\n  ${relativePath}\nwith the instructor's version.`);
    if (!confirmed) {
        return;
    }
    await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Syncing ${relativePath}…` }, async () => {
        await syncFileByRelativePath(relativePath);
    });
    vscode.window.showInformationMessage(`Synced: ${relativePath}`);
}
async function syncDirectory(uri) {
    const relativePath = (0, fileUtils_1.toRelativePath)(uri.fsPath);
    await syncDirectoryByRelativePath(relativePath);
}
async function browseInstructorFiles() {
    const base = (0, config_1.getInstructorBaseUrl)();
    ensureConnected(base);
    const manifest = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Fetching instructor content…' }, () => fetchJson(`${base}/manifest`));
    const directoryItems = [];
    for (const dir of manifest.directories) {
        const localDir = (0, fileUtils_1.toAbsolutePath)(dir.path);
        let exists = false;
        try {
            const stat = await fs.stat(localDir);
            exists = stat.isDirectory();
        }
        catch {
            exists = false;
        }
        if (!exists) {
            directoryItems.push({
                label: `$(folder) ${dir.path}`,
                description: 'New directory',
                entryType: 'directory',
                relativePath: dir.path,
            });
        }
    }
    const fileItems = [];
    for (const file of manifest.files) {
        const localFile = (0, fileUtils_1.toAbsolutePath)(file.path);
        let exists = false;
        try {
            const stat = await fs.stat(localFile);
            exists = stat.isFile();
            if (exists && stat.size === file.size) {
                const localHash = await (0, fileUtils_1.hashFile)(localFile);
                if (localHash === file.hash) {
                    continue;
                }
            }
        }
        catch {
            exists = false;
        }
        fileItems.push({
            label: `$(file) ${file.path}`,
            description: exists ? 'Changed file' : 'New file',
            detail: `Modified ${new Date(file.mtime).toLocaleString()}`,
            entryType: 'file',
            relativePath: file.path,
        });
    }
    const items = [...directoryItems, ...fileItems];
    if (items.length === 0) {
        vscode.window.showInformationMessage('No new directories or changed files from instructor.');
        return;
    }
    const picked = await vscode.window.showQuickPick(items, {
        title: 'Instructor Content — pick directories/files to sync',
        canPickMany: true,
    });
    if (!picked || picked.length === 0) {
        return;
    }
    const selectedDirectories = picked
        .filter(item => item.entryType === 'directory')
        .map(item => item.relativePath)
        .sort((a, b) => a.length - b.length);
    const selectedFiles = picked
        .filter(item => item.entryType === 'file')
        .map(item => item.relativePath)
        .filter(filePath => !selectedDirectories.some(dir => filePath.startsWith(`${dir}/`)));
    await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Syncing selected content…' }, async () => {
        for (const dir of selectedDirectories) {
            const url = `${base}/dir/${encodeURIComponent(dir)}`;
            const zipBuffer = await fetchRaw(url);
            const localDir = (0, fileUtils_1.toAbsolutePath)(dir);
            await (0, fileUtils_1.extractZip)(zipBuffer, localDir, false);
        }
        for (const file of selectedFiles) {
            await syncFileByRelativePath(file);
        }
    });
    vscode.window.showInformationMessage(`Synced ${selectedDirectories.length} director${selectedDirectories.length === 1 ? 'y' : 'ies'} and ${selectedFiles.length} file(s).`);
}
async function compareWithInstructor(uri) {
    const base = (0, config_1.getInstructorBaseUrl)();
    ensureConnected(base);
    if (!diffProvider) {
        throw new Error('Diff provider is not initialized.');
    }
    const relativePath = (0, fileUtils_1.toRelativePath)(uri.fsPath);
    const remote = await fetchRaw(`${base}/files/${encodeURIComponent(relativePath)}`);
    if (remote.includes(0)) {
        throw new Error('Cannot compare binary files in the VS Code text diff viewer.');
    }
    const remoteContent = remote.toString('utf8');
    const remoteUri = diffProvider.upsert(relativePath, remoteContent);
    const title = `Instructor ↔ Local: ${relativePath}`;
    await vscode.commands.executeCommand('vscode.diff', remoteUri, uri, title, { preview: true });
}
//# sourceMappingURL=client.js.map