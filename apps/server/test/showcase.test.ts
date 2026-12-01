import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Asset, Project } from '@asm/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.ts';
import { heroScore, HERO_THRESHOLD, nameTokens, pickDecor } from '../src/showcase.ts';
import { setup } from './helpers.ts';

const HOST = '127.0.0.1:47821';
const temp: string[] = [];
afterEach(() => {
  for (const d of temp.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe('main character from file names (ADR-039)', () => {
  it('splits names into words', () => {
    expect(nameTokens('MainCharacter_v2')).toEqual(['main', 'character', 'v']);
    expect(nameTokens('theropod')).toEqual(['theropod']);
  });

  it('is clear about a hero or player model and not about everything else', () => {
    const clear = ['Hero.fbx', 'Assets/Characters/Hero/Hero.fbx', 'Models/player.glb', 'Protagonist_Final.obj', 'MC.fbx'];
    for (const p of clear) expect(heroScore(p, p.split('.').pop()!, 1e6), p).toBeGreaterThanOrEqual(HERO_THRESHOLD);
    const unclear = ['Crate.fbx', 'Theropod.fbx', 'knight.glb', 'Enemies/Hero_Evil.fbx', 'Hero@Run.fbx', 'Hero_LOD2.fbx', 'Hero_sword.fbx', 'Models/NPC_villager.fbx'];
    for (const p of unclear) expect(heroScore(p, p.split('.').pop()!, 1e6), p).toBeLessThan(HERO_THRESHOLD);
  });

  it('prefers glb and avoids huge files', () => {
    expect(heroScore('Hero.glb', 'glb', 1e6)).toBeGreaterThan(heroScore('Hero.fbx', 'fbx', 1e6));
    expect(heroScore('Hero.fbx', 'fbx', 40e6)).toBeLessThan(HERO_THRESHOLD);
  });
});

describe('pedestal models', () => {
  const m = (path: string, size = 100_000) => ({ path, name: path, ext: 'glb' as const, size, url: '', score: 0 });
  it('takes small models from different folders in turn, and skips clips, copies and large files', () => {
    const picked = pickDecor(
      [m('a/one.glb'), m('a/two.glb'), m('b/three.glb'), m('c/four.glb'), m('a/Hero@Run.glb'), m('b/test_old.glb'), m('d/huge.glb', 9e6), m('e/tiny.glb', 100)],
      null,
    ).map((x) => x.path);
    expect(picked).toEqual(['a/one.glb', 'b/three.glb', 'c/four.glb', 'a/two.glb']);
  });

  it('never takes more than eight and leaves out the statue', () => {
    const many = Array.from({ length: 20 }, (_, i) => m(`f${i % 4}/model${String(i).padStart(2, '0')}.glb`));
    expect(pickDecor(many, null)).toHaveLength(8);
    expect(pickDecor(many, 'f0/model00.glb').map((x) => x.path)).not.toContain('f0/model00.glb');
  });
});

describe('showcase API', () => {
  async function app() {
    const base = setup();
    const dataDir = mkdtempSync(join(tmpdir(), 'asm-show-'));
    temp.push(dataDir);
    const server = await buildApp({ config: { port: 47821, devOrigins: [], webDistDir: join(tmpdir(), 'none'), dataDir }, token: 'a'.repeat(64), ...base });
    const root = mkdtempSync(join(tmpdir(), 'asm-showproj-'));
    temp.push(root);
    mkdirSync(join(root, 'Models'));
    const project: Project = { id: 'p1', name: 'P', rootPath: root, citySeed: 1, createdAt: 1, isDemo: false };
    base.repo.insertProject(project);
    const assets: Asset[] = [
      ['Models/Hero.fbx', 'fbx', 900_000],
      ['Models/Crate.glb', 'glb', 40_000],
      ['Models/Lamp.glb', 'glb', 30_000],
      ['Models/Notes.md', 'md', 100],
    ].map(([path, ext, size]) => ({ projectId: 'p1', path: path as string, kind: 'mesh', ext: ext as string, size: size as number, mtime: 1, departmentId: 'hq', provenance: 'observed' }));
    base.repo.replaceAssets('p1', assets);
    const call = (method: 'GET' | 'PUT' | 'POST' | 'DELETE', url: string, payload?: unknown, headers: Record<string, string> = {}) =>
      server.inject({ method, url, headers: { host: HOST, origin: `http://${HOST}`, ...headers }, payload: payload as never });
    return { call, ...base, dataDir };
  }

  it('finds the hero automatically and lets the Director choose another model, none, or an upload', async () => {
    const { call } = await app();
    const first = (await call('GET', '/api/projects/p1/showcase')).json();
    expect(first.statue).toMatchObject({ path: 'Models/Hero.fbx' });
    expect(first.statueSource).toBe('auto');
    expect(first.decor.map((d: { path: string }) => d.path)).toEqual(['Models/Crate.glb', 'Models/Lamp.glb']);
    expect(first.provenance).toBe('inferred');

    const chosen = (await call('PUT', '/api/projects/p1/showcase', { statue: 'asset', assetPath: 'Models/Lamp.glb', decor: 'auto' })).json();
    expect(chosen).toMatchObject({ statueSource: 'chosen', statue: { path: 'Models/Lamp.glb' } });
    expect(chosen.decor.map((d: { path: string }) => d.path)).toEqual(['Models/Crate.glb', 'Models/Hero.fbx']);

    expect((await call('PUT', '/api/projects/p1/showcase', { statue: 'asset', assetPath: 'Models/Notes.md', decor: 'auto' })).statusCode).toBe(400);
    expect((await call('PUT', '/api/projects/p1/showcase', { statue: 'custom', assetPath: null, decor: 'auto' })).statusCode).toBe(400);

    const none = (await call('PUT', '/api/projects/p1/showcase', { statue: 'none', assetPath: null, decor: 'none' })).json();
    expect(none).toMatchObject({ statue: null, statueSource: 'none', decor: [] });

    const glb = Buffer.concat([Buffer.from('glTF'), Buffer.alloc(40)]);
    expect((await call('POST', '/api/projects/p1/showcase/custom?ext=glb', glb, { 'content-type': 'application/octet-stream' })).statusCode).toBe(200);
    const custom = (await call('GET', '/api/projects/p1/showcase')).json();
    expect(custom).toMatchObject({ statueSource: 'custom', customExt: 'glb' });
    const file = await call('GET', '/api/projects/p1/showcase/custom');
    expect(file.statusCode).toBe(200);
    expect(file.rawPayload.subarray(0, 4).toString()).toBe('glTF');

    expect((await call('POST', '/api/projects/p1/showcase/custom?ext=glb', Buffer.from('not a model'), { 'content-type': 'application/octet-stream' })).statusCode).toBe(400);
    expect((await call('POST', '/api/projects/p1/showcase/custom?ext=exe', glb, { 'content-type': 'application/octet-stream' })).statusCode).toBe(400);

    const removed = (await call('DELETE', '/api/projects/p1/showcase/custom')).json();
    expect(removed).toMatchObject({ customExt: null, statueSource: 'auto' });
  });

  it('stays silent about demo and unknown projects', async () => {
    const { call, repo } = await app();
    repo.insertProject({ id: 'demo', name: 'D', rootPath: 'demo://d', citySeed: 2, createdAt: 2, isDemo: true });
    expect((await call('GET', '/api/projects/demo/showcase')).statusCode).toBe(404);
    expect((await call('GET', '/api/projects/none/showcase')).statusCode).toBe(404);
  });
});

