import { createReadStream } from 'node:fs';
import { mkdir, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { basename, dirname, join } from 'node:path';
import type { FastifyInstance } from 'fastify';
import { DEFAULT_SHOWCASE_PREFS, SHOWCASE_EXTS, type Asset, type Project, type Showcase, type ShowcaseExt, type ShowcaseModel, type ShowcasePrefs } from '@asm/shared';
import { ShowcasePrefsSchema } from '@asm/shared/schema';
import type { Repo } from './store/repo.ts';

/**
 * Showcase of a studio (V1.1, ADR-039): a statue of the main character in the fountain and small models
 * on pedestals in the courtyard. Which models is inferred from file names and sizes only; the files are
 * not opened here. The Director can choose another model, none, or upload one (stored in the app's data
 * folder, never in the project).
 */

/** A name must score at least this to be taken as "clearly the main character" without a choice. */
export const HERO_THRESHOLD = 10;
export const STATUE_MAX_BYTES = 15 * 1024 * 1024;
export const DECOR_MAX_BYTES = 3 * 1024 * 1024;
export const DECOR_MIN_BYTES = 2 * 1024;
export const MAX_DECOR = 8;
export const CUSTOM_MAX_BYTES = 30 * 1024 * 1024;

const STRONG = new Set(['hero', 'heroine', 'protagonist', 'player', 'avatar', 'mc', 'champion', 'maincharacter', 'mainchar']);
const MEDIUM = new Set(['knight', 'warrior', 'wizard', 'mage', 'ranger', 'adventurer', 'character', 'char', 'human', 'girl', 'boy', 'man', 'woman']);
const NOT_HERO = new Set(['enemy', 'enemies', 'npc', 'monster', 'boss', 'zombie', 'villager', 'mob', 'creature']);
const ACCESSORY = new Set(['weapon', 'sword', 'shield', 'hat', 'helmet', 'gun', 'bow', 'axe', 'staff', 'armor', 'armour', 'boots', 'cape']);
const JUNK = new Set(['collider', 'proxy', 'test', 'old', 'backup', 'temp', 'tmp', 'bak', 'copy', 'anim', 'animation', 'animations', 'rig', 'skeleton', 'lod']);
const HERO_FOLDERS = new Set(['hero', 'heroes', 'player', 'players', 'protagonist', 'maincharacter', 'mainchar']);
const CHAR_FOLDERS = new Set(['character', 'characters']);

/** Words of a file or folder name: split at separators, digits and camelCase. */
export function nameTokens(name: string): string[] {
  return name
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .toLowerCase()
    .split(/[^a-z]+/)
    .filter(Boolean);
}

/** How clearly a model file points at the project's main character (name and folders only). */
export function heroScore(path: string, ext: string, size: number): number {
  const parts = path.split('/');
  const file = parts.pop() ?? '';
  const stem = file.replace(/\.[^.]+$/, '');
  const tokens = nameTokens(stem);
  const compact = tokens.join('');
  let score = 0;
  if (tokens.some((t) => STRONG.has(t)) || STRONG.has(compact)) score += 10;
  else if (tokens.some((t) => MEDIUM.has(t))) score += 4;
  for (const folder of parts.flatMap(nameTokens)) {
    if (HERO_FOLDERS.has(folder)) score += 5;
    else if (CHAR_FOLDERS.has(folder)) score += 2;
  }
  if (tokens.some((t) => NOT_HERO.has(t)) || parts.some((p) => nameTokens(p).some((t) => NOT_HERO.has(t)))) score -= 8;
  if (tokens.some((t) => ACCESSORY.has(t))) score -= 3;
  if (stem.includes('@') || tokens.some((t) => JUNK.has(t)) || /lod\d/i.test(stem)) score -= 6;
  if (ext === 'glb') score += 1;
  if (size > STATUE_MAX_BYTES) score -= 5;
  return score;
}

const isShowcaseExt = (e: string): e is ShowcaseExt => (SHOWCASE_EXTS as readonly string[]).includes(e);

function modelOf(projectId: string, a: Pick<Asset, 'path' | 'ext' | 'size'>): ShowcaseModel {
  return {
    path: a.path,
    name: a.path.split('/').pop()!.replace(/\.[^.]+$/, ''),
    ext: a.ext as ShowcaseExt,
    size: a.size,
    url: `/api/projects/${encodeURIComponent(projectId)}/file?path=${encodeURIComponent(a.path)}`,
    score: heroScore(a.path, a.ext, a.size),
  };
}

/** Up to `MAX_DECOR` small models, one folder after the other so the courtyard shows variety. */
export function pickDecor(models: ShowcaseModel[], exclude: string | null): ShowcaseModel[] {
  const ok = models
    .filter((m) => m.path !== exclude && m.size >= DECOR_MIN_BYTES && m.size <= DECOR_MAX_BYTES && !m.path.includes('@') && !nameTokens(m.name).some((t) => JUNK.has(t)))
    .sort((a, b) => a.path.localeCompare(b.path));
  const groups = new Map<string, ShowcaseModel[]>();
  for (const m of ok) groups.set(dirname(m.path), [...(groups.get(dirname(m.path)) ?? []), m]);
  const queues = [...groups.values()];
  const out: ShowcaseModel[] = [];
  for (let round = 0; out.length < MAX_DECOR && queues.some((q) => q.length > round); round++) {
    for (const q of queues) {
      if (q[round] && out.length < MAX_DECOR) out.push(q[round]!);
    }
  }
  return out;
}

export function customDir(dataDir: string): string {
  return join(dataDir, 'showcase');
}

async function customFile(dataDir: string, projectId: string): Promise<{ file: string; ext: ShowcaseExt; size: number; mtime: number } | null> {
  for (const ext of SHOWCASE_EXTS) {
    const file = join(customDir(dataDir), `${projectId}.${ext}`);
    try {
      const st = await stat(file);
      if (st.isFile()) return { file, ext, size: st.size, mtime: Math.round(st.mtimeMs) };
    } catch {
      // not this extension
    }
  }
  return null;
}

export function getPrefs(repo: Repo, projectId: string): ShowcasePrefs {
  const raw = repo.getShowcasePrefs(projectId);
  const parsed = raw ? ShowcasePrefsSchema.safeParse(raw) : null;
  return parsed?.success ? parsed.data : { ...DEFAULT_SHOWCASE_PREFS };
}

export async function buildShowcase(repo: Repo, dataDir: string, project: Project): Promise<Showcase> {
  const prefs = getPrefs(repo, project.id);
  const models = repo.modelAssets(project.id).filter((a) => isShowcaseExt(a.ext)).map((a) => modelOf(project.id, a));
  const candidates = [...models].sort((a, b) => b.score - a.score || a.path.localeCompare(b.path)).slice(0, 30);
  const custom = await customFile(dataDir, project.id);
  let statue: ShowcaseModel | null = null;
  let statueSource: Showcase['statueSource'] = 'none';
  if (prefs.statue === 'asset') {
    statue = models.find((m) => m.path === prefs.assetPath) ?? null;
    if (statue) statueSource = 'chosen';
  } else if (prefs.statue === 'custom' && custom) {
    statue = { path: basename(custom.file), name: 'Your model', ext: custom.ext, size: custom.size, url: `/api/projects/${encodeURIComponent(project.id)}/showcase/custom?v=${custom.mtime}`, score: 0 };
    statueSource = 'custom';
  } else if (prefs.statue === 'auto') {
    const best = candidates.find((m) => m.size <= STATUE_MAX_BYTES);
    if (best && best.score >= HERO_THRESHOLD) {
      statue = best;
      statueSource = 'auto';
    }
  }
  const decor = prefs.decor === 'none' ? [] : pickDecor(models, statue?.path ?? null);
  return { prefs, statue, statueSource, candidates, decor, customExt: custom?.ext ?? null, provenance: project.isDemo ? 'demo' : 'inferred' };
}

/** True when the first bytes look like the claimed model format (not a full validation). */
export function looksLike(ext: ShowcaseExt, head: Buffer): boolean {
  if (ext === 'glb') return head.subarray(0, 4).toString('latin1') === 'glTF';
  if (ext === 'fbx') return head.subarray(0, 18).toString('latin1') === 'Kaydara FBX Binary' || head.subarray(0, 64).toString('latin1').includes('FBX');
  const text = head.subarray(0, 2000).toString('utf8');
  return !text.includes('\0') && /^\s*(#|v |vn |vt |o |g |mtllib|f )/m.test(text);
}

export function registerShowcaseRoutes(app: FastifyInstance, deps: { repo: Repo; dataDir: string }): void {
  const { repo, dataDir } = deps;
  app.addContentTypeParser('application/octet-stream', { parseAs: 'buffer', bodyLimit: CUSTOM_MAX_BYTES }, (_req, body, done) => done(null, body));

  const real = (id: string): Project | undefined => {
    const p = repo.getProject(id);
    return p && !p.isDemo ? p : undefined;
  };

  app.get<{ Params: { id: string } }>('/api/projects/:id/showcase', async (req, reply) => {
    const p = real(req.params.id);
    if (!p) return reply.code(404).send({ error: 'not found' });
    return buildShowcase(repo, dataDir, p);
  });

  app.put<{ Params: { id: string } }>('/api/projects/:id/showcase', async (req, reply) => {
    const p = real(req.params.id);
    if (!p) return reply.code(404).send({ error: 'not found' });
    const parsed = ShowcasePrefsSchema.safeParse(req.body);
    if (!parsed.success) return reply.code(400).send({ error: 'invalid choice' });
    const prefs = parsed.data;
    if (prefs.statue === 'asset' && !(prefs.assetPath && repo.getAsset(p.id, prefs.assetPath) && isShowcaseExt(repo.getAsset(p.id, prefs.assetPath)!.ext))) {
      return reply.code(400).send({ error: 'that model is not in the project inventory' });
    }
    if (prefs.statue === 'custom' && !(await customFile(dataDir, p.id))) return reply.code(400).send({ error: 'upload a model first' });
    repo.setShowcasePrefs(p.id, prefs);
    return buildShowcase(repo, dataDir, p);
  });

  // The Director's own model for the fountain: stored in the app data folder only.
  app.post<{ Params: { id: string }; Querystring: { ext?: string }; Body: Buffer }>('/api/projects/:id/showcase/custom', { bodyLimit: CUSTOM_MAX_BYTES }, async (req, reply) => {
    const p = real(req.params.id);
    if (!p) return reply.code(404).send({ error: 'not found' });
    const ext = (req.query.ext ?? '').toLowerCase();
    if (!isShowcaseExt(ext)) return reply.code(400).send({ error: 'use a .glb, .fbx or .obj file' });
    const body = req.body;
    if (!Buffer.isBuffer(body) || body.length === 0) return reply.code(400).send({ error: 'no file received' });
    if (!looksLike(ext, body)) return reply.code(400).send({ error: `that does not look like a .${ext} model` });
    await mkdir(customDir(dataDir), { recursive: true });
    for (const other of SHOWCASE_EXTS) await rm(join(customDir(dataDir), `${p.id}.${other}`), { force: true });
    await writeFile(join(customDir(dataDir), `${p.id}.${ext}`), body);
    repo.setShowcasePrefs(p.id, { ...getPrefs(repo, p.id), statue: 'custom', assetPath: null });
    return buildShowcase(repo, dataDir, p);
  });

  app.get<{ Params: { id: string } }>('/api/projects/:id/showcase/custom', async (req, reply) => {
    const p = real(req.params.id);
    const file = p ? await customFile(dataDir, p.id) : null;
    if (!file) return reply.code(404).send({ error: 'not found' });
    reply
      .header('content-type', 'application/octet-stream')
      .header('cache-control', 'no-store')
      .header('x-content-type-options', 'nosniff')
      .header('content-security-policy', "default-src 'none'; sandbox");
    return reply.send(createReadStream(file.file));
  });

  app.delete<{ Params: { id: string } }>('/api/projects/:id/showcase/custom', async (req, reply) => {
    const p = real(req.params.id);
    if (!p) return reply.code(404).send({ error: 'not found' });
    for (const ext of SHOWCASE_EXTS) await rm(join(customDir(dataDir), `${p.id}.${ext}`), { force: true });
    const prefs = getPrefs(repo, p.id);
    if (prefs.statue === 'custom') repo.setShowcasePrefs(p.id, { ...prefs, statue: 'auto' });
    return buildShowcase(repo, dataDir, p);
  });
}

/** Removes every uploaded model (data purge). */
export async function removeAllCustom(dataDir: string): Promise<void> {
  await rm(customDir(dataDir), { recursive: true, force: true });
}

/** Removes the uploaded model of one project (the project was removed). */
export async function removeCustomOf(dataDir: string, projectId: string): Promise<void> {
  try {
    for (const f of await readdir(customDir(dataDir))) if (f.startsWith(`${projectId}.`)) await rm(join(customDir(dataDir), f), { force: true });
  } catch {
    // no folder yet
  }
}
