import * as vscode from 'vscode';
import { getRole } from './config';
import { connectToInstructor } from './config';
import { startServer, stopServer, isRunning } from './server';
import {
    syncFile,
    syncDirectory,
    browseInstructorFiles,
    pushFileToStudents,
    pushDirectoryToStudents,
} from './client';
import { initLogger, disposeLogger, showActivityLog } from './logger';
import { getWorkspaceRoot } from './fileUtils';

let statusBarItem: vscode.StatusBarItem;

export async function activate(context: vscode.ExtensionContext): Promise<void> {
    const role = getRole();

    // Set context key so menus show/hide correctly
    await vscode.commands.executeCommand('setContext', 'classroomSync.isInstructor', role === 'instructor');
    await vscode.commands.executeCommand('setContext', 'classroomSync.isStudent', role === 'student');

    // Logger (instructor only — students don't need it)
    if (role === 'instructor') {
        try {
            initLogger(getWorkspaceRoot());
        } catch {
            // No workspace open yet; logger will be a no-op
        }
    }

    // Status bar
    statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
    context.subscriptions.push(statusBarItem);
    updateStatusBar(role, false);
    statusBarItem.show();

    const onServerStatusChange = (running: boolean) => updateStatusBar(role, running);

    // --- Instructor commands ---
    context.subscriptions.push(
        vscode.commands.registerCommand('classroomSync.startServer', async () => {
            try {
                await startServer(onServerStatusChange);
            } catch (err) {
                vscode.window.showErrorMessage(`Failed to start server: ${err}`);
            }
        })
    );

    context.subscriptions.push(
        vscode.commands.registerCommand('classroomSync.stopServer', async () => {
            try {
                await stopServer(onServerStatusChange);
            } catch (err) {
                vscode.window.showErrorMessage(`Failed to stop server: ${err}`);
            }
        })
    );

    context.subscriptions.push(
        vscode.commands.registerCommand('classroomSync.pushFile', async (uri: vscode.Uri) => {
            try {
                await pushFileToStudents(uri);
            } catch (err) {
                vscode.window.showErrorMessage(`Push failed: ${err}`);
            }
        })
    );

    context.subscriptions.push(
        vscode.commands.registerCommand('classroomSync.pushDirectory', async (uri: vscode.Uri) => {
            try {
                await pushDirectoryToStudents(uri);
            } catch (err) {
                vscode.window.showErrorMessage(`Push failed: ${err}`);
            }
        })
    );

    context.subscriptions.push(
        vscode.commands.registerCommand('classroomSync.showActivityLog', () => {
            showActivityLog();
        })
    );

    // --- Student commands ---
    context.subscriptions.push(
        vscode.commands.registerCommand('classroomSync.connectToInstructor', async () => {
            try {
                await connectToInstructor();
            } catch (err) {
                vscode.window.showErrorMessage(`Connect failed: ${err}`);
            }
        })
    );

    context.subscriptions.push(
        vscode.commands.registerCommand('classroomSync.syncFile', async (uri: vscode.Uri) => {
            try {
                await syncFile(uri);
            } catch (err) {
                vscode.window.showErrorMessage(`Sync failed: ${err}`);
            }
        })
    );

    context.subscriptions.push(
        vscode.commands.registerCommand('classroomSync.syncDirectory', async (uri: vscode.Uri) => {
            try {
                await syncDirectory(uri);
            } catch (err) {
                vscode.window.showErrorMessage(`Sync failed: ${err}`);
            }
        })
    );

    context.subscriptions.push(
        vscode.commands.registerCommand('classroomSync.browse', async () => {
            try {
                await browseInstructorFiles();
            } catch (err) {
                vscode.window.showErrorMessage(`Browse failed: ${err}`);
            }
        })
    );

    // Auto-start server if instructor role
    if (role === 'instructor') {
        try {
            await startServer(onServerStatusChange);
        } catch (err) {
            vscode.window.showErrorMessage(
                `Classroom Sync: Could not auto-start server — ${err}`
            );
        }
    }
}

export function deactivate(): Promise<void> | void {
    disposeLogger();
    if (isRunning()) {
        return stopServer(() => {});
    }
}

function updateStatusBar(role: 'instructor' | 'student', serverRunning: boolean): void {
    if (role === 'instructor') {
        if (serverRunning) {
            statusBarItem.text = '$(broadcast) Sync: Serving';
            statusBarItem.tooltip = 'Classroom Sync — instructor server is running. Click to stop.';
            statusBarItem.command = 'classroomSync.stopServer';
            statusBarItem.backgroundColor = undefined;
        } else {
            statusBarItem.text = '$(broadcast) Sync: Stopped';
            statusBarItem.tooltip = 'Classroom Sync — instructor server is stopped. Click to start.';
            statusBarItem.command = 'classroomSync.startServer';
            statusBarItem.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
        }
    } else {
        statusBarItem.text = '$(cloud-download) Sync: Student';
        statusBarItem.tooltip = 'Classroom Sync — right-click files in Explorer to sync from instructor.';
        statusBarItem.command = 'classroomSync.browse';
        statusBarItem.backgroundColor = undefined;
    }
}
