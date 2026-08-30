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
exports.syncFile = syncFile;
exports.syncDirectory = syncDirectory;
exports.browseInstructorFiles = browseInstructorFiles;
exports.pushFileToStudents = pushFileToStudents;
exports.pushDirectoryToStudents = pushDirectoryToStudents;
const vscode = __importStar(require("vscode"));
const fs = __importStar(require("fs/promises"));
const path = __importStar(require("path"));
const http = __importStar(require("http"));
const config_1 = require("./config");
const fileUtils_1 = require("./fileUtils");
// ---------- Low-level HTTP helpers ----------
function fetchRaw(url, token) {
    return new Promise((resolve, reject) => {
        const req = http.get(url, { headers: { 'x-sync-token': token } }, res => {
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
async function fetchJson(url, token) {
    const buf = await fetchRaw(url, token);
    return JSON.parse(buf.toString('utf8'));
}
function ensureConnected(base) {
    if (!base || base === 'http://:3000') {
        throw new Error('No instructor connection configured. Run "Classroom Sync: Connect to Instructor" first.');
    }
}
// ---------- Confirmation helpers ----------
/**
 * Show a confirmation dialog.
 * Returns true if the user approved (and saves "always allow" if they chose it).
 */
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
// ---------- Public commands ----------
async function syncFile(uri) {
    const base = (0, config_1.getInstructorBaseUrl)();
    ensureConnected(base);
    const token = (0, config_1.getToken)();
    const relativePath = (0, fileUtils_1.toRelativePath)(uri.fsPath);
    const confirmed = await confirmSync(`This will overwrite your local copy of:\n  ${relativePath}\nwith the instructor's version.`);
    if (!confirmed) {
        return;
    }
    await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: `Syncing ${relativePath}…` }, async () => {
        const url = `${base}/files/${encodeURIComponent(relativePath)}`;
        const content = await fetchRaw(url, token);
        const dest = (0, fileUtils_1.toAbsolutePath)(relativePath);
        await fs.mkdir(path.dirname(dest), { recursive: true });
        await fs.writeFile(dest, content);
    });
    vscode.window.showInformationMessage(`Synced: ${relativePath}`);
}
async function syncDirectory(uri) {
    const base = (0, config_1.getInstructorBaseUrl)();
    ensureConnected(base);
    const token = (0, config_1.getToken)();
    const relativePath = (0, fileUtils_1.toRelativePath)(uri.fsPath);
    const label = relativePath || '(workspace root)';
    await vscode.window.withProgress({
        location: vscode.ProgressLocation.Notification,
        title: `Fetching manifest for ${label}…`,
    }, async () => {
        const url = `${base}/dir/${encodeURIComponent(relativePath)}`;
        const zipBuffer = await fetchRaw(url, token);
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
            lines.push(`Delete ${diff.toDelete.length} file(s): ${diff.toDelete.join(', ')}`);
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
        await (0, fileUtils_1.extractZip)(zipBuffer, localDir, /* deleteExtras */ diff.toDelete.length > 0);
        vscode.window.showInformationMessage(`Synced: ${label}`);
    });
}
async function browseInstructorFiles() {
    const base = (0, config_1.getInstructorBaseUrl)();
    ensureConnected(base);
    const token = (0, config_1.getToken)();
    const files = await vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title: 'Fetching instructor file list…' }, () => fetchJson(`${base}/files`, token));
    const picked = await vscode.window.showQuickPick(files.map(f => ({
        label: f.path,
        description: new Date(f.mtime).toLocaleString(),
    })), { title: 'Instructor Files — Pick a file to sync', canPickMany: true });
    if (!picked || picked.length === 0) {
        return;
    }
    for (const item of picked) {
        const relativePath = item.label;
        const url = `${base}/files/${encodeURIComponent(relativePath)}`;
        const content = await fetchRaw(url, token);
        const dest = (0, fileUtils_1.toAbsolutePath)(relativePath);
        await fs.mkdir(path.dirname(dest), { recursive: true });
        await fs.writeFile(dest, content);
    }
    vscode.window.showInformationMessage(`Synced ${picked.length} file(s).`);
}
// ---------- Push (instructor → students) ----------
async function pushFileToStudents(uri) {
    const hosts = (0, config_1.getStudentHosts)();
    if (hosts.length === 0) {
        vscode.window.showWarningMessage('No student hosts configured. Add them to classroomSync.studentHosts in settings.');
        return;
    }
    const token = (0, config_1.getToken)();
    const filename = path.basename(uri.fsPath);
    const content = await fs.readFile(uri.fsPath);
    const results = await Promise.allSettled(hosts.map(host => pushToStudent(host, filename, content, token)));
    const failed = results.filter(r => r.status === 'rejected');
    if (failed.length === 0) {
        vscode.window.showInformationMessage(`Pushed "${filename}" to ${hosts.length} student(s).`);
    }
    else {
        vscode.window.showWarningMessage(`Pushed to ${hosts.length - failed.length}/${hosts.length} students. ` +
            `${failed.length} failed.`);
    }
}
/**
 * Push a directory to every student. A student that already has a directory at
 * the same relative path is skipped entirely — no diffing, no overwriting.
 * They rename or delete theirs if they want the instructor's copy.
 */
async function pushDirectoryToStudents(uri) {
    const hosts = (0, config_1.getStudentHosts)();
    if (hosts.length === 0) {
        vscode.window.showWarningMessage('No student hosts configured. Add them to classroomSync.studentHosts in settings.');
        return;
    }
    const token = (0, config_1.getToken)();
    const relativePath = (0, fileUtils_1.toRelativePath)(uri.fsPath);
    if (!relativePath || relativePath.startsWith('..')) {
        vscode.window.showErrorMessage('Only folders inside the workspace can be pushed to students.');
        return;
    }
    const results = await vscode.window.withProgress({
        location: vscode.ProgressLocation.Notification,
        title: `Pushing ${relativePath} to ${hosts.length} student(s)…`,
    }, async () => {
        const zipBuffer = await (0, fileUtils_1.zipDirectory)(uri.fsPath);
        return Promise.allSettled(hosts.map(host => pushDirToStudent(host, relativePath, zipBuffer, token)));
    });
    const written = results.filter(r => r.status === 'fulfilled' && r.value.written).length;
    const skipped = results.filter(r => r.status === 'fulfilled' && !r.value.written).length;
    const failed = results.length - written - skipped;
    const parts = [`Pushed "${relativePath}" to ${written} student(s)`];
    if (skipped > 0) {
        parts.push(`${skipped} already had it (skipped)`);
    }
    if (failed > 0) {
        parts.push(`${failed} failed`);
    }
    const message = parts.join('; ') + '.';
    if (failed > 0) {
        vscode.window.showWarningMessage(message);
    }
    else {
        vscode.window.showInformationMessage(message);
    }
}
function pushToStudent(host, filename, content, token) {
    return postToStudent(host, `/push/${encodeURIComponent(filename)}`, content, token)
        .then(() => undefined);
}
function pushDirToStudent(host, relativePath, zipBuffer, token) {
    return postToStudent(host, `/push-dir/${encodeURIComponent(relativePath)}`, zipBuffer, token).then(body => {
        const parsed = JSON.parse(body.toString('utf8'));
        // Older student builds answer { ok: true } with no `written` flag; treat
        // that as a successful write rather than a skip.
        return { written: parsed.written !== false };
    });
}
function postToStudent(host, urlPath, content, token) {
    return new Promise((resolve, reject) => {
        const [hostname, portStr] = host.includes(':') ? host.split(':') : [host, '3000'];
        const port = parseInt(portStr, 10);
        const options = {
            hostname,
            port,
            path: urlPath,
            method: 'POST',
            headers: {
                'x-sync-token': token,
                'Content-Type': 'application/octet-stream',
                'Content-Length': content.length,
            },
        };
        const req = http.request(options, res => {
            const chunks = [];
            res.on('data', (c) => chunks.push(c));
            res.on('end', () => {
                if (res.statusCode === 200) {
                    resolve(Buffer.concat(chunks));
                }
                else {
                    reject(new Error(`HTTP ${res.statusCode} from ${host}`));
                }
            });
        });
        req.on('error', reject);
        req.write(content);
        req.end();
    });
}
//# sourceMappingURL=client.js.map