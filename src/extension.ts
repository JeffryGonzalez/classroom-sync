import * as vscode from 'vscode';
import { connectToInstructor, getInstructorHost } from './config';
import {
    syncFile,
    syncDirectory,
    browseInstructorFiles,
    compareWithInstructor,
    registerInstructorDiffProvider,
} from './client';

let statusBarItem: vscode.StatusBarItem;

export async function activate(context: vscode.ExtensionContext): Promise<void> {
    registerInstructorDiffProvider(context);

    statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
    statusBarItem.command = 'classroomSync.connectToInstructor';
    context.subscriptions.push(statusBarItem);
    refreshStatusBar();
    statusBarItem.show();

    context.subscriptions.push(
        vscode.workspace.onDidChangeConfiguration(event => {
            if (
                event.affectsConfiguration('classroomSync.instructorHost') ||
                event.affectsConfiguration('classroomSync.port')
            ) {
                refreshStatusBar();
            }
        })
    );

    context.subscriptions.push(
        vscode.commands.registerCommand('classroomSync.connectToInstructor', async () => {
            await connectToInstructor();
            refreshStatusBar();
        })
    );

    context.subscriptions.push(
        vscode.commands.registerCommand('classroomSync.syncFile', async (uri: vscode.Uri) => {
            await syncFile(uri);
        })
    );

    context.subscriptions.push(
        vscode.commands.registerCommand('classroomSync.syncDirectory', async (uri: vscode.Uri) => {
            await syncDirectory(uri);
        })
    );

    context.subscriptions.push(
        vscode.commands.registerCommand('classroomSync.browse', async () => {
            await browseInstructorFiles();
        })
    );

    context.subscriptions.push(
        vscode.commands.registerCommand('classroomSync.compareWithInstructor', async (uri: vscode.Uri) => {
            await compareWithInstructor(uri);
        })
    );
}

export function deactivate(): void {}

function refreshStatusBar(): void {
    const instructorHost = getInstructorHost().trim();
    if (instructorHost) {
        statusBarItem.text = '$(cloud-download) Sync: Connected';
        statusBarItem.tooltip =
            'Classroom Sync connected. Click to update connection details.';
    } else {
        statusBarItem.text = '$(cloud-offline) Sync: Not connected';
        statusBarItem.tooltip =
            'Classroom Sync is not connected. Click to configure instructor address.';
    }
}
