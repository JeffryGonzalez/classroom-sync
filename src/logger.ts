import * as vscode from 'vscode';
import * as fs from 'fs/promises';
import * as path from 'path';

let outputChannel: vscode.OutputChannel | null = null;
let logFilePath: string | null = null;

export function initLogger(workspaceRoot: string): void {
    outputChannel = vscode.window.createOutputChannel('Classroom Sync — Activity');
    logFilePath = path.join(workspaceRoot, '.classroom-sync', 'activity.log');

    // Ensure the log directory exists (fire and forget)
    fs.mkdir(path.dirname(logFilePath), { recursive: true }).catch(() => {});
}

export function disposeLogger(): void {
    outputChannel?.dispose();
    outputChannel = null;
}

export function logActivity(
    studentIp: string,
    action: 'MANIFEST' | 'SYNC FILE' | 'SYNC DIR' | 'PUSH' | 'DENIED',
    detail: string = ''
): void {
    const timestamp = new Date().toLocaleTimeString('en-US', { hour12: false });
    const ip = studentIp.padEnd(15);
    const act = action.padEnd(10);
    const line = `[${timestamp}] ${ip}  ${act}  ${detail}`.trimEnd();

    outputChannel?.appendLine(line);

    if (logFilePath) {
        fs.appendFile(logFilePath, line + '\n').catch(() => {});
    }
}

export function showActivityLog(): void {
    outputChannel?.show(true); // true = don't steal focus from editor
}
