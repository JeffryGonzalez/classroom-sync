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
exports.activate = activate;
exports.deactivate = deactivate;
const vscode = __importStar(require("vscode"));
const config_1 = require("./config");
const config_2 = require("./config");
const server_1 = require("./server");
const client_1 = require("./client");
const logger_1 = require("./logger");
const fileUtils_1 = require("./fileUtils");
let statusBarItem;
async function activate(context) {
    const role = (0, config_1.getRole)();
    // Set context key so menus show/hide correctly
    await vscode.commands.executeCommand('setContext', 'classroomSync.isInstructor', role === 'instructor');
    await vscode.commands.executeCommand('setContext', 'classroomSync.isStudent', role === 'student');
    // Logger (instructor only — students don't need it)
    if (role === 'instructor') {
        try {
            (0, logger_1.initLogger)((0, fileUtils_1.getWorkspaceRoot)());
        }
        catch {
            // No workspace open yet; logger will be a no-op
        }
    }
    // Status bar
    statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
    context.subscriptions.push(statusBarItem);
    updateStatusBar(role, false);
    statusBarItem.show();
    const onServerStatusChange = (running) => updateStatusBar(role, running);
    // --- Instructor commands ---
    context.subscriptions.push(vscode.commands.registerCommand('classroomSync.startServer', async () => {
        try {
            await (0, server_1.startServer)(onServerStatusChange);
        }
        catch (err) {
            vscode.window.showErrorMessage(`Failed to start server: ${err}`);
        }
    }));
    context.subscriptions.push(vscode.commands.registerCommand('classroomSync.stopServer', async () => {
        try {
            await (0, server_1.stopServer)(onServerStatusChange);
        }
        catch (err) {
            vscode.window.showErrorMessage(`Failed to stop server: ${err}`);
        }
    }));
    context.subscriptions.push(vscode.commands.registerCommand('classroomSync.pushFile', async (uri) => {
        try {
            await (0, client_1.pushFileToStudents)(uri);
        }
        catch (err) {
            vscode.window.showErrorMessage(`Push failed: ${err}`);
        }
    }));
    context.subscriptions.push(vscode.commands.registerCommand('classroomSync.pushDirectory', async (uri) => {
        try {
            await (0, client_1.pushDirectoryToStudents)(uri);
        }
        catch (err) {
            vscode.window.showErrorMessage(`Push failed: ${err}`);
        }
    }));
    context.subscriptions.push(vscode.commands.registerCommand('classroomSync.showActivityLog', () => {
        (0, logger_1.showActivityLog)();
    }));
    // --- Student commands ---
    context.subscriptions.push(vscode.commands.registerCommand('classroomSync.connectToInstructor', async () => {
        try {
            await (0, config_2.connectToInstructor)();
        }
        catch (err) {
            vscode.window.showErrorMessage(`Connect failed: ${err}`);
        }
    }));
    context.subscriptions.push(vscode.commands.registerCommand('classroomSync.syncFile', async (uri) => {
        try {
            await (0, client_1.syncFile)(uri);
        }
        catch (err) {
            vscode.window.showErrorMessage(`Sync failed: ${err}`);
        }
    }));
    context.subscriptions.push(vscode.commands.registerCommand('classroomSync.syncDirectory', async (uri) => {
        try {
            await (0, client_1.syncDirectory)(uri);
        }
        catch (err) {
            vscode.window.showErrorMessage(`Sync failed: ${err}`);
        }
    }));
    context.subscriptions.push(vscode.commands.registerCommand('classroomSync.browse', async () => {
        try {
            await (0, client_1.browseInstructorFiles)();
        }
        catch (err) {
            vscode.window.showErrorMessage(`Browse failed: ${err}`);
        }
    }));
    // Auto-start server if instructor role
    if (role === 'instructor') {
        try {
            await (0, server_1.startServer)(onServerStatusChange);
        }
        catch (err) {
            vscode.window.showErrorMessage(`Classroom Sync: Could not auto-start server — ${err}`);
        }
    }
}
function deactivate() {
    (0, logger_1.disposeLogger)();
    if ((0, server_1.isRunning)()) {
        return (0, server_1.stopServer)(() => { });
    }
}
function updateStatusBar(role, serverRunning) {
    if (role === 'instructor') {
        if (serverRunning) {
            statusBarItem.text = '$(broadcast) Sync: Serving';
            statusBarItem.tooltip = 'Classroom Sync — instructor server is running. Click to stop.';
            statusBarItem.command = 'classroomSync.stopServer';
            statusBarItem.backgroundColor = undefined;
        }
        else {
            statusBarItem.text = '$(broadcast) Sync: Stopped';
            statusBarItem.tooltip = 'Classroom Sync — instructor server is stopped. Click to start.';
            statusBarItem.command = 'classroomSync.startServer';
            statusBarItem.backgroundColor = new vscode.ThemeColor('statusBarItem.warningBackground');
        }
    }
    else {
        statusBarItem.text = '$(cloud-download) Sync: Student';
        statusBarItem.tooltip = 'Classroom Sync — right-click files in Explorer to sync from instructor.';
        statusBarItem.command = 'classroomSync.browse';
        statusBarItem.backgroundColor = undefined;
    }
}
//# sourceMappingURL=extension.js.map