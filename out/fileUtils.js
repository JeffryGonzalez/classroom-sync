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
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.getClassRootResolved = getClassRootResolved;
exports.toRelativePath = toRelativePath;
exports.toAbsolutePath = toAbsolutePath;
exports.walkDir = walkDir;
exports.sha256 = sha256;
exports.hashFile = hashFile;
exports.zipPreviewPaths = zipPreviewPaths;
exports.previewZipDiff = previewZipDiff;
exports.extractZip = extractZip;
const fs = __importStar(require("fs/promises"));
const path = __importStar(require("path"));
const crypto = __importStar(require("crypto"));
const jszip_1 = __importDefault(require("jszip"));
const config_1 = require("./config");
function normalizeToPosix(p) {
    return p.replace(/\\/g, '/');
}
function classRootResolved() {
    return path.resolve((0, config_1.getClassRoot)());
}
function assertInsideRoot(root, candidate) {
    const rel = path.relative(root, candidate);
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
        throw new Error(`Path is outside class root: ${candidate}`);
    }
}
function getClassRootResolved() {
    return classRootResolved();
}
function toRelativePath(absolutePath) {
    const root = classRootResolved();
    const resolvedPath = path.resolve(absolutePath);
    assertInsideRoot(root, resolvedPath);
    return normalizeToPosix(path.relative(root, resolvedPath));
}
function toAbsolutePath(relativePath) {
    const root = classRootResolved();
    const resolvedPath = path.resolve(root, relativePath);
    assertInsideRoot(root, resolvedPath);
    return resolvedPath;
}
async function walkDir(dir, baseDir = dir) {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const results = [];
    for (const entry of entries) {
        const abs = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            results.push(...await walkDir(abs, baseDir));
        }
        else if (entry.isFile()) {
            const stat = await fs.stat(abs);
            results.push({
                relativePath: normalizeToPosix(path.relative(baseDir, abs)),
                absolutePath: abs,
                mtime: stat.mtimeMs,
                size: stat.size,
            });
        }
    }
    return results;
}
async function sha256(content) {
    return crypto.createHash('sha256').update(content).digest('hex');
}
async function hashFile(filePath) {
    const content = await fs.readFile(filePath);
    return sha256(content);
}
async function zipPreviewPaths(zipBuffer) {
    const zip = await jszip_1.default.loadAsync(zipBuffer);
    return new Set(Object.keys(zip.files)
        .filter(name => !zip.files[name].dir)
        .map(normalizeToPosix));
}
async function previewZipDiff(zipBuffer, targetDir) {
    const incomingPaths = await zipPreviewPaths(zipBuffer);
    let existing = [];
    try {
        const walked = await walkDir(targetDir);
        existing = walked.map(f => f.relativePath);
    }
    catch {
        existing = [];
    }
    const existingSet = new Set(existing);
    const toAdd = [...incomingPaths].filter(p => !existingSet.has(p));
    const toUpdate = [...incomingPaths].filter(p => existingSet.has(p));
    const toDelete = existing.filter(p => !incomingPaths.has(p));
    return { toAdd, toUpdate, toDelete };
}
async function extractZip(zipBuffer, targetDir, deleteExtras) {
    const zip = await jszip_1.default.loadAsync(zipBuffer);
    await fs.mkdir(targetDir, { recursive: true });
    if (deleteExtras) {
        const diff = await previewZipDiff(zipBuffer, targetDir);
        for (const rel of diff.toDelete) {
            await fs.rm(path.join(targetDir, rel), { force: true });
        }
    }
    for (const [relativePath, zipEntry] of Object.entries(zip.files)) {
        if (zipEntry.dir) {
            continue;
        }
        const normalizedRelPath = normalizeToPosix(relativePath);
        const dest = path.join(targetDir, normalizedRelPath);
        await fs.mkdir(path.dirname(dest), { recursive: true });
        const content = await zipEntry.async('nodebuffer');
        await fs.writeFile(dest, content);
    }
}
//# sourceMappingURL=fileUtils.js.map