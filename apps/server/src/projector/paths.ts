import type { Project } from '@asm/shared';

/** Case-insensitive, forward-slash, no trailing slash. Windows paths are case-insensitive. */
export function normalizePath(p: string): string {
  let out = p.replace(/\\/g, '/').toLowerCase();
  while (out.length > 1 && out.endsWith('/')) out = out.slice(0, -1);
  return out;
}

export function isInside(child: string, root: string): boolean {
  const c = normalizePath(child);
  const r = normalizePath(root);
  return c === r || c.startsWith(r + '/');
}

/** Longest registered root that contains cwd. Demo events only map to demo projects and vice versa. */
export function mapProject(cwd: string | null | undefined, projects: Project[], demo: boolean): Project | null {
  if (!cwd) return null;
  let best: Project | null = null;
  for (const p of projects) {
    if (p.isDemo !== demo) continue;
    if (isInside(cwd, p.rootPath) && (!best || p.rootPath.length > best.rootPath.length)) best = p;
  }
  return best;
}

/** Path relative to the project root when inside it, otherwise the normalized absolute path. */
export function relativeTo(target: string, root: string | null): string {
  const t = normalizePath(target);
  if (!root) return t;
  const r = normalizePath(root);
  if (t === r) return '';
  return t.startsWith(r + '/') ? t.slice(r.length + 1) : t;
}
