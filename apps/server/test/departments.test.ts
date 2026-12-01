import { describe, expect, it } from 'vitest';
import { classifyDepartment } from '../src/projector/departments.ts';
import { globToRegExp } from '../src/projector/glob.ts';
import { mapProject, normalizePath } from '../src/projector/paths.ts';
import type { Project } from '@asm/shared';

describe('glob', () => {
  it('matches common patterns', () => {
    expect(globToRegExp('**/ui/**').test('assets/ui/menu.uxml')).toBe(true);
    expect(globToRegExp('**/ui/**').test('ui/menu.uxml')).toBe(true);
    expect(globToRegExp('**/ui/**').test('assets/build/menu.uxml')).toBe(false);
    expect(globToRegExp('**/*.{fbx,png}').test('a/b/c.png')).toBe(true);
    expect(globToRegExp('**/*.cs').test('player.cs')).toBe(true);
    expect(globToRegExp('**/*.test.*').test('src/a.test.ts')).toBe(true);
  });
});

describe('classifyDepartment', () => {
  const root = 'C:\\Games\\Neon';
  const c = (target: string, extra: Record<string, string> = {}) =>
    classifyDepartment({ toolName: 'Edit', target: `${root}\\${target}`, projectRoot: root, ...extra });

  it.each([
    ['Assets\\Scripts\\UI\\Menu.cs', 'ui'],
    ['Assets\\Scripts\\Player\\Movement.cs', 'characters'],
    ['Assets\\Scripts\\Core\\GameLoop.cs', 'gameplay'],
    ['Assets\\Enemies\\Drone\\DroneAI.cs', 'enemies'],
    ['Assets\\Tests\\EditMode\\MoveTests.cs', 'qa'],
    ['Assets\\VFX\\Rain.vfx', 'vfx'],
    ['Assets\\Shaders\\Neon.shadergraph', 'vfx'],
    ['Assets\\Animations\\Run.anim', 'animations'],
    ['Assets\\Scenes\\Docks.unity', 'environment'],
    ['Assets\\Buildings\\Tower.fbx', 'buildings'],
    ['Assets\\Props\\Crate.prefab', 'props'],
    ['Docs\\Lore\\Factions.md', 'lore'],
    ['Assets\\Imports\\Textures\\sign.png', 'warehouse'],
    ['Assets\\Textures\\sign.png', 'warehouse'],
    ['README.md', 'hq'],
  ])('%s → %s', (target, dept) => {
    expect(c(target)).toBe(dept);
  });

  it('uses agent type roles first', () => {
    expect(c('Assets\\Scripts\\Core\\GameLoop.cs', { agentType: 'qa-tester' })).toBe('qa');
  });

  it('falls back on command head and HQ', () => {
    expect(classifyDepartment({ toolName: 'Bash', commandHead: 'vitest' })).toBe('qa');
    expect(classifyDepartment({ toolName: 'Bash', commandHead: 'npm' })).toBe('gameplay');
    expect(classifyDepartment({ toolName: 'WebSearch' })).toBe('hq');
  });
});

describe('mapProject', () => {
  const p = (id: string, rootPath: string, isDemo = false): Project => ({ id, name: id, rootPath, citySeed: 1, createdAt: 0, isDemo });
  const projects = [p('outer', 'C:\\Games'), p('inner', 'C:/Games/Neon/'), p('demo', 'demo://neon', true)];

  it('picks the longest matching root, case-insensitively', () => {
    expect(mapProject('c:\\games\\neon\\Assets', projects, false)?.id).toBe('inner');
    expect(mapProject('C:\\Games\\Other', projects, false)?.id).toBe('outer');
    expect(mapProject('C:\\GamesX', projects, false)).toBeNull();
  });
  it('keeps demo and real projects apart', () => {
    expect(mapProject('demo://neon/x', projects, false)).toBeNull();
    expect(mapProject('demo://neon/x', projects, true)?.id).toBe('demo');
    expect(mapProject('C:\\Games\\Neon', projects, true)).toBeNull();
  });
  it('normalizes', () => {
    expect(normalizePath('C:\\A\\B\\')).toBe('c:/a/b');
  });
});
