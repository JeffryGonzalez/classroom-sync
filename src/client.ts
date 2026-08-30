import * as vscode from 'vscode';
import * as fs from 'fs/promises';
import * as path from 'path';
import * as http from 'http';
import {
    getInstructorBaseUrl,
    getToken,
    getStudentHosts,
    getAlwaysAllowSync,
    setAlwaysAllowSync,
} from './config';
import {
    getWorkspaceRoot,
    toRelativePath,
    toAbsolutePath,
    previewZipDiff,
    extractZip,
    zipDirectory,
} from './fileUtils';

// ---------- Low-level HTTP helpers ----------

function fetchRaw(url: string, token: string): Promise<Buffer> {
    return new Promise((resolve, reject) => {
        const req = http.get(url, { headers: { 'x-sync-token': token } }, res => {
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

async function fetchJson<T>(url: string, token: string): Promise<T> {
    const buf = await fetchRaw(url, token);
    return JSON.parse(buf.toString('utf8')) as T;
}

function ensureConnected(base: string): void {
    if (!base || base === 'http://:3000') {
        throw new Error(
            'No instructor connection configured. Run "Classroom Sync: Connect to Instructor" first.'
        );
    }
}

// ---------- Confirmation helpers ----------

/**
 * Show a confirmation dialog.
 * Returns true if the user approved (and saves "always allow" if they chose it).
 */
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

// ---------- Public commands ----------

export async function syncFile(uri: vscode.Uri): Promise<void> {
    const base = getInstructorBaseUrl();
    ensureConnected(base);

    const token = getToken();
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
            const url = `${base}/files/${encodeURIComponent(relativePath)}`;
            const content = await fetchRaw(url, token);
            const dest = toAbsolutePath(relativePath);
            await fs.mkdir(path.dirname(dest), { recursive: true });
            await fs.writeFile(dest, content);
        }
    );

    vscode.window.showInformationMessage(`Synced: ${relativePath}`);
}

export async function syncDirectory(uri: vscode.Uri): Promise<void> {
    const base = getInstructorBaseUrl();
    ensureConnected(base);

    const token = getToken();
    const relativePath = toRelativePath(uri.fsPath);
    const label = relativePath || '(workspace root)';

    await vscode.window.withProgress(
        {
            location: vscode.ProgressLocation.Notification,
            title: `Fetching manifest for ${label}…`,
        },
        async () => {
            const url = `${base}/dir/${encodeURIComponent(relativePath)}`;
            const zipBuffer = await fetchRaw(url, token);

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

            await extractZip(zipBuffer, localDir, /* deleteExtras */ diff.toDelete.length > 0);
            vscode.window.showInformationMessage(`Synced: ${label}`);
        }
    );
}

export async function browseInstructorFiles(): Promise<void> {
    const base = getInstructorBaseUrl();
    ensureConnected(base);

    const token = getToken();

    type FileEntry = { path: string; mtime: number };

    const files = await vscode.window.withProgress<FileEntry[]>(
        { location: vscode.ProgressLocation.Notification, title: 'Fetching instructor file list…' },
        () => fetchJson<FileEntry[]>(`${base}/files`, token)
    );

    const picked = await vscode.window.showQuickPick(
        files.map(f => ({
            label: f.path,
            description: new Date(f.mtime).toLocaleString(),
        })),
        { title: 'Instructor Files — Pick a file to sync', canPickMany: true }
    );

    if (!picked || picked.length === 0) {
        return;
    }

    for (const item of picked) {
        const relativePath = item.label;
        const url = `${base}/files/${encodeURIComponent(relativePath)}`;
        const content = await fetchRaw(url, token);
        const dest = toAbsolutePath(relativePath);
        await fs.mkdir(path.dirname(dest), { recursive: true });
        await fs.writeFile(dest, content);
    }

    vscode.window.showInformationMessage(`Synced ${picked.length} file(s).`);
}

// ---------- Push (instructor → students) ----------

export async function pushFileToStudents(uri: vscode.Uri): Promise<void> {
    const hosts = getStudentHosts();

    if (hosts.length === 0) {
        vscode.window.showWarningMessage(
            'No student hosts configured. Add them to classroomSync.studentHosts in settings.'
        );
        return;
    }

    const token = getToken();
    const filename = path.basename(uri.fsPath);
    const content = await fs.readFile(uri.fsPath);

    const results = await Promise.allSettled(
        hosts.map(host => pushToStudent(host, filename, content, token))
    );

    const failed = results.filter(r => r.status === 'rejected');
    if (failed.length === 0) {
        vscode.window.showInformationMessage(
            `Pushed "${filename}" to ${hosts.length} student(s).`
        );
    } else {
        vscode.window.showWarningMessage(
            `Pushed to ${hosts.length - failed.length}/${hosts.length} students. ` +
            `${failed.length} failed.`
        );
    }
}

/**
 * Push a directory to every student. A student that already has a directory at
 * the same relative path is skipped entirely — no diffing, no overwriting.
 * They rename or delete theirs if they want the instructor's copy.
 */
export async function pushDirectoryToStudents(uri: vscode.Uri): Promise<void> {
    const hosts = getStudentHosts();

    if (hosts.length === 0) {
        vscode.window.showWarningMessage(
            'No student hosts configured. Add them to classroomSync.studentHosts in settings.'
        );
        return;
    }

    const token = getToken();
    const relativePath = toRelativePath(uri.fsPath);

    if (!relativePath || relativePath.startsWith('..')) {
        vscode.window.showErrorMessage(
            'Only folders inside the workspace can be pushed to students.'
        );
        return;
    }

    const results = await vscode.window.withProgress(
        {
            location: vscode.ProgressLocation.Notification,
            title: `Pushing ${relativePath} to ${hosts.length} student(s)…`,
        },
        async () => {
            const zipBuffer = await zipDirectory(uri.fsPath);
            return Promise.allSettled(
                hosts.map(host => pushDirToStudent(host, relativePath, zipBuffer, token))
            );
        }
    );

    const written = results.filter(
        r => r.status === 'fulfilled' && r.value.written
    ).length;
    const skipped = results.filter(
        r => r.status === 'fulfilled' && !r.value.written
    ).length;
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
    } else {
        vscode.window.showInformationMessage(message);
    }
}

function pushToStudent(
    host: string,
    filename: string,
    content: Buffer,
    token: string
): Promise<void> {
    return postToStudent(host, `/push/${encodeURIComponent(filename)}`, content, token)
        .then(() => undefined);
}

function pushDirToStudent(
    host: string,
    relativePath: string,
    zipBuffer: Buffer,
    token: string
): Promise<{ written: boolean }> {
    return postToStudent(
        host,
        `/push-dir/${encodeURIComponent(relativePath)}`,
        zipBuffer,
        token
    ).then(body => {
        const parsed = JSON.parse(body.toString('utf8')) as { written?: boolean };
        // Older student builds answer { ok: true } with no `written` flag; treat
        // that as a successful write rather than a skip.
        return { written: parsed.written !== false };
    });
}

function postToStudent(
    host: string,
    urlPath: string,
    content: Buffer,
    token: string
): Promise<Buffer> {
    return new Promise((resolve, reject) => {
        const [hostname, portStr] = host.includes(':') ? host.split(':') : [host, '3000'];
        const port = parseInt(portStr, 10);

        const options: http.RequestOptions = {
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
            const chunks: Buffer[] = [];
            res.on('data', (c: Buffer) => chunks.push(c));
            res.on('end', () => {
                if (res.statusCode === 200) {
                    resolve(Buffer.concat(chunks));
                } else {
                    reject(new Error(`HTTP ${res.statusCode} from ${host}`));
                }
            });
        });

        req.on('error', reject);
        req.write(content);
        req.end();
    });
}
