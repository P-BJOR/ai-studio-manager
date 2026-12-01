import { lstat, readdir } from 'node:fs/promises';
import { extname, join, relative, sep } from 'node:path';
import { setImmediate as yieldToLoop } from 'node:timers/promises';
import { assetKind, type Asset, type DepartmentId } from '@asm/shared';
import { classifyDepartment, type PathRule } from '../projector/departments.ts';

/**
 * Read-only project scanner (V0.4, ADR-031). It lists files and reads their size and modification
 * time; it never opens file contents, never follows symbolic links and never writes to the project.
 */

/** Folders that hold generated, cached or third-party files rather than project assets. */
export const IGNORED_DIRS = new Set([
  '.git', '.svn', '.hg', '.vs', '.vscode', '.idea', '.gradle', '.cache', '.next', '.claude',
  'node_modules', '__pycache__', 'library', 'temp', 'obj', 'logs', 'usersettings', 'build', 'builds',
  'dist', 'out', 'bin', 'intermediate', 'deriveddatacache', 'saved', 'binaries', 'test-results', 'coverage',
]);

/** File names that may hold credentials: never listed, never previewed (CLAUDE.md hard rule 3). */
export function isSensitiveName(name: string): boolean {
  const n = name.toLowerCase();
  return (
    n === '.env' || n.startsWith('.env.') || n.endsWith('.env') ||
    /\.(pem|key|pfx|p12|keystore|jks|ppk|asc|gpg|kdbx)$/.test(n) ||
    /^id_(rsa|dsa|ecdsa|ed25519)/.test(n) ||
    /(credential|secret|token|password)/.test(n) ||
    n === '.npmrc' || n === '.netrc' || n === '.pypirc' || n === '.git-credentials'
  );
}

export interface ScanResult {
  assets: Asset[];
  files: number;
  bytes: number;
  truncated: boolean;
}

export interface ScanOptions {
  maxFiles?: number;
  /** Department rules for this project (project rules first). */
  rules: PathRule[];
  /** Folder-room project: only the path rules classify (ADR-038). */
  strict?: boolean;
  now?: number;
}

const STAT_BATCH = 64;

export async function scanProject(projectId: string, root: string, opts: ScanOptions): Promise<ScanResult> {
  const maxFiles = opts.maxFiles ?? 200_000;
  const assets: Asset[] = [];
  let bytes = 0;
  let truncated = false;
  const stack = [root];

  while (stack.length > 0 && !truncated) {
    const dir = stack.pop()!;
    let entries;
    try {
      entries = await readdir(dir, { withFileTypes: true });
    } catch {
      continue; // unreadable folder: skip, keep scanning
    }
    const files: string[] = [];
    for (const e of entries) {
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        if (!IGNORED_DIRS.has(e.name.toLowerCase())) stack.push(join(dir, e.name));
      } else if (e.isFile()) {
        const lower = e.name.toLowerCase();
        if (lower.endsWith('.meta') || isSensitiveName(e.name)) continue;
        files.push(join(dir, e.name));
      }
    }
    for (let i = 0; i < files.length; i += STAT_BATCH) {
      const batch = files.slice(i, i + STAT_BATCH);
      const stats = await Promise.all(batch.map((f) => lstat(f).catch(() => null)));
      batch.forEach((file, k) => {
        const st = stats[k];
        if (!st || !st.isFile() || assets.length >= maxFiles) {
          if (st && assets.length >= maxFiles) truncated = true;
          return;
        }
        const rel = relative(root, file).split(sep).join('/');
        const ext = extname(file).slice(1).toLowerCase();
        const departmentId: DepartmentId = classifyDepartment({ toolName: 'scan', target: file, projectRoot: root, strict: opts.strict }, opts.rules);
        assets.push({ projectId, path: rel, kind: assetKind(ext), ext, size: st.size, mtime: Math.round(st.mtimeMs), departmentId, provenance: 'observed' });
        bytes += st.size;
      });
      if (truncated) break;
    }
    await yieldToLoop(); // keep the server responsive during large scans
  }
  return { assets, files: assets.length, bytes, truncated };
}
