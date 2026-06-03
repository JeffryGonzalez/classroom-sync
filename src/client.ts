import * as vscode from 'vscode';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as crypto from 'crypto';
import * as http from 'http';
import {
    getInstructorBaseUrl,
    getAuthMode,
    getToken,
    getAlwaysAllowSync,
    setAlwaysAllowSync,
} from './config';
import {
    toRelativePath,
    toAbsolutePath,
    previewZipDiff,
    extractZip,
    hashFile,
} from './fileUtils';

type ManifestFile = { path: string; mtime: number; size: number; hash: string };
type ManifestDirectory = { path: string };
type ManifestResponse = { files: ManifestFile[]; directories: ManifestDirectory[] };

const INSTRUCTOR_DIFF_SCHEME = 'classroom-sync-instructor';

class InstructorDiffProvider implements vscode.TextDocumentContentProvider {
    private readonly emitter = new vscode.EventEmitter<vscode.Uri>();
    readonly onDidChange = this.emitter.event;
    private readonly docs = new Map<string, string>();

    upsert(relativePath: string, content: string): vscode.Uri {
        const id = crypto.randomUUID();
        const uri = vscode.Uri.parse(
            `${INSTRUCTOR_DIFF_SCHEME}:/${encodeURIComponent(relativePath)}?id=${id}`
        );
        this.docs.set(uri.toString(), content);
        this.emitter.fire(uri);
        return uri;
    }

    provideTextDocumentContent(uri: vscode.Uri): string {
        return this.docs.get(uri.toString()) ?? '';
    }
}

let diffProvider: InstructorDiffProvider | null = null;

export function registerInstructorDiffProvider(context: vscode.ExtensionContext): void {
    if (diffProvider) {
        return;
    }
    diffProvider = new InstructorDiffProvider();
    context.subscriptions.push(
        vscode.workspace.registerTextDocumentContentProvider(INSTRUCTOR_DIFF_SCHEME, diffProvider)
    );
}

function buildHeaders(): Record<string, string> {
    if (getAuthMode() === 'token') {
        const token = getToken();
        if (!token) {
            throw new Error('Auth mode is token, but no token is configured.');
        }
        return { 'x-sync-token': token };
    }
    return {};
}

function fetchRaw(url: string): Promise<Buffer> {
    return new Promise((resolve, reject) => {
        const req = http.get(url, { headers: buildHeaders() }, res => {
            if (res.statusCode !== 200) {
                reject(new Error(`HTTP ${res.statusCode} from ${url}`));
                return;
            }
            const chunks: Buffer[] = [];
            res.on('data', (c: Buffer) => chunks.push(c));
            res.on('end', () => resolve(Buffer.concat(chunks)));
        });
        req.on('error', reject);
    });
}

async function fetchJson<T>(url: string): Promise<T> {
    const buf = await fetchRaw(url);
    return JSON.parse(buf.toString('utf8')) as T;
}

function ensureConnected(base: string): void {
    if (!base || base === 'http://:3000') {
        throw new Error(
            'No instructor connection configured. Run "Classroom Sync: Connect to Instructor" first.'
        );
    }
}

async function confirmSync(detail: string): Promise<boolean> {
    if (getAlwaysAllowSync()) {
        return true;
    }

    const answer = await vscode.window.showWarningMessage(
        'Sync from Instructor',
        { modal: true, detail },
        'Sync',
        'Always Allow',
        'Cancel'
    );

    if (answer === 'Always Allow') {
        await setAlwaysAllowSync(true);
        return true;
    }
    return answer === 'Sync';
}

async function syncFileByRelativePath(relativePath: string): Promise<void> {
    const base = getInstructorBaseUrl();
    ensureConnected(base);
    const url = `${base}/files/${encodeURIComponent(relativePath)}`;
    const content = await fetchRaw(url);
    const dest = toAbsolutePath(relativePath);
    await fs.mkdir(path.dirname(dest), { recursive: true });
    await fs.writeFile(dest, content);
}

async function syncDirectoryByRelativePath(relativePath: string): Promise<void> {
    const base = getInstructorBaseUrl();
    ensureConnected(base);
    const label = relativePath || '(class root)';

    await vscode.window.withProgress(
        {
            location: vscode.ProgressLocation.Notification,
            title: `Fetching instructor directory for ${label}…`,
        },
        async () => {
            const url = `${base}/dir/${encodeURIComponent(relativePath)}`;
            const zipBuffer = await fetchRaw(url);

            const localDir = toAbsolutePath(relativePath);
            const diff = await previewZipDiff(zipBuffer, localDir);

            const lines: string[] = [];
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

            await extractZip(zipBuffer, localDir, diff.toDelete.length > 0);
            vscode.window.showInformationMessage(`Synced: ${label}`);
        }
    );
}

export async function syncFile(uri: vscode.Uri): Promise<void> {
    const relativePath = toRelativePath(uri.fsPath);
    const confirmed = await confirmSync(
        `This will overwrite your local copy of:\n  ${relativePath}\nwith the instructor's version.`
    );
    if (!confirmed) {
        return;
    }

    await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: `Syncing ${relativePath}…` },
        async () => {
            await syncFileByRelativePath(relativePath);
        }
    );
    vscode.window.showInformationMessage(`Synced: ${relativePath}`);
}

export async function syncDirectory(uri: vscode.Uri): Promise<void> {
    const relativePath = toRelativePath(uri.fsPath);
    await syncDirectoryByRelativePath(relativePath);
}

export async function browseInstructorFiles(): Promise<void> {
    const base = getInstructorBaseUrl();
    ensureConnected(base);

    const manifest = await vscode.window.withProgress<ManifestResponse>(
        { location: vscode.ProgressLocation.Notification, title: 'Fetching instructor content…' },
        () => fetchJson<ManifestResponse>(`${base}/manifest`)
    );

    type BrowseItem = vscode.QuickPickItem & {
        entryType: 'file' | 'directory';
        relativePath: string;
    };

    const directoryItems: BrowseItem[] = [];
    for (const dir of manifest.directories) {
        const localDir = toAbsolutePath(dir.path);
        let exists = false;
        try {
            const stat = await fs.stat(localDir);
            exists = stat.isDirectory();
        } catch {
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

    const fileItems: BrowseItem[] = [];
    for (const file of manifest.files) {
        const localFile = toAbsolutePath(file.path);
        let exists = false;
        try {
            const stat = await fs.stat(localFile);
            exists = stat.isFile();
            if (exists && stat.size === file.size) {
                const localHash = await hashFile(localFile);
                if (localHash === file.hash) {
                    continue;
                }
            }
        } catch {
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

    const picked = await vscode.window.showQuickPick<BrowseItem>(items, {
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

    await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: 'Syncing selected content…' },
        async () => {
            for (const dir of selectedDirectories) {
                const url = `${base}/dir/${encodeURIComponent(dir)}`;
                const zipBuffer = await fetchRaw(url);
                const localDir = toAbsolutePath(dir);
                await extractZip(zipBuffer, localDir, false);
            }

            for (const file of selectedFiles) {
                await syncFileByRelativePath(file);
            }
        }
    );

    vscode.window.showInformationMessage(
        `Synced ${selectedDirectories.length} director${selectedDirectories.length === 1 ? 'y' : 'ies'} and ${selectedFiles.length} file(s).`
    );
}

export async function compareWithInstructor(uri: vscode.Uri): Promise<void> {
    const base = getInstructorBaseUrl();
    ensureConnected(base);
    if (!diffProvider) {
        throw new Error('Diff provider is not initialized.');
    }

    const relativePath = toRelativePath(uri.fsPath);
    const remote = await fetchRaw(`${base}/files/${encodeURIComponent(relativePath)}`);

    if (remote.includes(0)) {
        throw new Error('Cannot compare binary files in the VS Code text diff viewer.');
    }

    const remoteContent = remote.toString('utf8');
    const remoteUri = diffProvider.upsert(relativePath, remoteContent);
    const title = `Instructor ↔ Local: ${relativePath}`;
    await vscode.commands.executeCommand('vscode.diff', remoteUri, uri, title, { preview: true });
}
