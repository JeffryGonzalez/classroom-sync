import * as fs from 'fs/promises';
import * as path from 'path';
import * as crypto from 'crypto';
import JSZip from 'jszip';
import { getClassRoot } from './config';

function normalizeToPosix(p: string): string {
    return p.replace(/\\/g, '/');
}

function classRootResolved(): string {
    return path.resolve(getClassRoot());
}

function assertInsideRoot(root: string, candidate: string): void {
    const rel = path.relative(root, candidate);
    if (rel.startsWith('..') || path.isAbsolute(rel)) {
        throw new Error(`Path is outside class root: ${candidate}`);
    }
}

export function getClassRootResolved(): string {
    return classRootResolved();
}

export function toRelativePath(absolutePath: string): string {
    const root = classRootResolved();
    const resolvedPath = path.resolve(absolutePath);
    assertInsideRoot(root, resolvedPath);
    return normalizeToPosix(path.relative(root, resolvedPath));
}

export function toAbsolutePath(relativePath: string): string {
    const root = classRootResolved();
    const resolvedPath = path.resolve(root, relativePath);
    assertInsideRoot(root, resolvedPath);
    return resolvedPath;
}

export type FileStat = {
    relativePath: string;
    absolutePath: string;
    mtime: number;
    size: number;
};

export async function walkDir(
    dir: string,
    baseDir: string = dir
): Promise<FileStat[]> {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    const results: FileStat[] = [];

    for (const entry of entries) {
        const abs = path.join(dir, entry.name);
        if (entry.isDirectory()) {
            results.push(...await walkDir(abs, baseDir));
        } else if (entry.isFile()) {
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

export async function sha256(content: Buffer): Promise<string> {
    return crypto.createHash('sha256').update(content).digest('hex');
}

export async function hashFile(filePath: string): Promise<string> {
    const content = await fs.readFile(filePath);
    return sha256(content);
}

export async function zipPreviewPaths(zipBuffer: Buffer): Promise<Set<string>> {
    const zip = await JSZip.loadAsync(zipBuffer);
    return new Set(
        Object.keys(zip.files)
            .filter(name => !zip.files[name].dir)
            .map(normalizeToPosix)
    );
}

export async function previewZipDiff(
    zipBuffer: Buffer,
    targetDir: string
): Promise<{ toAdd: string[]; toUpdate: string[]; toDelete: string[] }> {
    const incomingPaths = await zipPreviewPaths(zipBuffer);

    let existing: string[] = [];
    try {
        const walked = await walkDir(targetDir);
        existing = walked.map(f => f.relativePath);
    } catch {
        existing = [];
    }

    const existingSet = new Set(existing);
    const toAdd = [...incomingPaths].filter(p => !existingSet.has(p));
    const toUpdate = [...incomingPaths].filter(p => existingSet.has(p));
    const toDelete = existing.filter(p => !incomingPaths.has(p));

    return { toAdd, toUpdate, toDelete };
}

export async function extractZip(
    zipBuffer: Buffer,
    targetDir: string,
    deleteExtras: boolean
): Promise<void> {
    const zip = await JSZip.loadAsync(zipBuffer);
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
