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
exports.initLogger = initLogger;
exports.disposeLogger = disposeLogger;
exports.logActivity = logActivity;
exports.showActivityLog = showActivityLog;
const vscode = __importStar(require("vscode"));
const fs = __importStar(require("fs/promises"));
const path = __importStar(require("path"));
let outputChannel = null;
let logFilePath = null;
function initLogger(workspaceRoot) {
    outputChannel = vscode.window.createOutputChannel('Classroom Sync — Activity');
    logFilePath = path.join(workspaceRoot, '.classroom-sync', 'activity.log');
    // Ensure the log directory exists (fire and forget)
    fs.mkdir(path.dirname(logFilePath), { recursive: true }).catch(() => { });
}
function disposeLogger() {
    outputChannel?.dispose();
    outputChannel = null;
}
function logActivity(studentIp, action, detail = '') {
    const timestamp = new Date().toLocaleTimeString('en-US', { hour12: false });
    const ip = studentIp.padEnd(15);
    const act = action.padEnd(10);
    const line = `[${timestamp}] ${ip}  ${act}  ${detail}`.trimEnd();
    outputChannel?.appendLine(line);
    if (logFilePath) {
        fs.appendFile(logFilePath, line + '\n').catch(() => { });
    }
}
function showActivityLog() {
    outputChannel?.show(true); // true = don't steal focus from editor
}
//# sourceMappingURL=logger.js.map