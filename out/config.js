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
exports.getPort = getPort;
exports.getToken = getToken;
exports.getAuthMode = getAuthMode;
exports.getClassRoot = getClassRoot;
exports.getInstructorHost = getInstructorHost;
exports.getAlwaysAllowSync = getAlwaysAllowSync;
exports.setAlwaysAllowSync = setAlwaysAllowSync;
exports.getInstructorBaseUrl = getInstructorBaseUrl;
exports.connectToInstructor = connectToInstructor;
const vscode = __importStar(require("vscode"));
function cfg() {
    return vscode.workspace.getConfiguration('classroomSync');
}
function getPort() {
    return cfg().get('port', 3000);
}
function getToken() {
    return cfg().get('token', '');
}
function getAuthMode() {
    return cfg().get('authMode', 'none');
}
function getClassRoot() {
    return cfg().get('classRoot', 'C:\\Users\\Student\\class');
}
function getInstructorHost() {
    return cfg().get('instructorHost', '');
}
function getAlwaysAllowSync() {
    return cfg().get('alwaysAllowSync', false);
}
async function setAlwaysAllowSync(value) {
    await cfg().update('alwaysAllowSync', value, vscode.ConfigurationTarget.Workspace);
}
function getInstructorBaseUrl() {
    const host = getInstructorHost();
    const port = getPort();
    return `http://${host}:${port}`;
}
/**
 * Prompts the student for the instructor's connection string and saves it
 * to workspace settings. Accepts either a bare IP or "ip:port?token=xxx".
 */
async function connectToInstructor() {
    const input = await vscode.window.showInputBox({
        title: 'Connect to Instructor',
        prompt: 'Paste instructor address (e.g. 10.0.0.4 or 10.0.0.4:3000?token=abc)',
        ignoreFocusOut: true,
    });
    if (!input) {
        return;
    }
    let host = input.trim();
    let port = 3000;
    let token = '';
    // Parse optional ?token= query param
    const tokenMatch = host.match(/\?token=(.+)$/);
    if (tokenMatch) {
        token = tokenMatch[1];
        host = host.replace(/\?token=.+$/, '');
    }
    // Parse optional :port
    const portMatch = host.match(/:(\d+)$/);
    if (portMatch) {
        port = parseInt(portMatch[1], 10);
        host = host.replace(/:\d+$/, '');
    }
    const config = vscode.workspace.getConfiguration('classroomSync');
    await config.update('instructorHost', host, vscode.ConfigurationTarget.Workspace);
    await config.update('port', port, vscode.ConfigurationTarget.Workspace);
    if (token) {
        await config.update('token', token, vscode.ConfigurationTarget.Workspace);
        await config.update('authMode', 'token', vscode.ConfigurationTarget.Workspace);
    }
    const tokenMsg = token
        ? ' Token saved and auth mode set to token.'
        : ' Auth mode remains unchanged.';
    vscode.window.showInformationMessage(`Connected to instructor at ${host}:${port}.${tokenMsg}`);
}
//# sourceMappingURL=config.js.map