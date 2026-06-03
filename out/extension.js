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
const client_1 = require("./client");
let statusBarItem;
async function activate(context) {
    (0, client_1.registerInstructorDiffProvider)(context);
    statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
    statusBarItem.command = 'classroomSync.connectToInstructor';
    context.subscriptions.push(statusBarItem);
    refreshStatusBar();
    statusBarItem.show();
    context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(event => {
        if (event.affectsConfiguration('classroomSync.instructorHost') ||
            event.affectsConfiguration('classroomSync.port')) {
            refreshStatusBar();
        }
    }));
    context.subscriptions.push(vscode.commands.registerCommand('classroomSync.connectToInstructor', async () => {
        await (0, config_1.connectToInstructor)();
        refreshStatusBar();
    }));
    context.subscriptions.push(vscode.commands.registerCommand('classroomSync.syncFile', async (uri) => {
        await (0, client_1.syncFile)(uri);
    }));
    context.subscriptions.push(vscode.commands.registerCommand('classroomSync.syncDirectory', async (uri) => {
        await (0, client_1.syncDirectory)(uri);
    }));
    context.subscriptions.push(vscode.commands.registerCommand('classroomSync.browse', async () => {
        await (0, client_1.browseInstructorFiles)();
    }));
    context.subscriptions.push(vscode.commands.registerCommand('classroomSync.compareWithInstructor', async (uri) => {
        await (0, client_1.compareWithInstructor)(uri);
    }));
}
function deactivate() { }
function refreshStatusBar() {
    const instructorHost = (0, config_1.getInstructorHost)().trim();
    if (instructorHost) {
        statusBarItem.text = '$(cloud-download) Sync: Connected';
        statusBarItem.tooltip =
            'Classroom Sync connected. Click to update connection details.';
    }
    else {
        statusBarItem.text = '$(cloud-offline) Sync: Not connected';
        statusBarItem.tooltip =
            'Classroom Sync is not connected. Click to configure instructor address.';
    }
}
//# sourceMappingURL=extension.js.map