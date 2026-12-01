import { layoutRooms, type DepartmentId, type DepartmentRule, type RoomLayout } from '@asm/shared';
import { matchGlob } from './glob.ts';
import { relativeTo } from './paths.ts';

export interface PathRule {
  department: DepartmentId;
  globs: string[];
}

/**
 * Default activity → department rules. First match wins, so specific folders come before
 * generic file extensions. These are heuristics: results are always marked `inferred`.
 * Per-project rules (V0.4, `department_rules`) are checked before these.
 */
export const DEFAULT_PATH_RULES: PathRule[] = [
  { department: 'qa', globs: ['**/test/**', '**/tests/**', '**/testing/**', '**/__tests__/**', '**/*.test.*', '**/*.spec.*', '**/*tests.cs', '**/editmode/**', '**/playmode/**'] },
  { department: 'ui', globs: ['**/ui/**', '**/hud/**', '**/menus/**', '**/menu/**', '**/gui/**', '**/*.uxml', '**/*.uss'] },
  { department: 'vfx', globs: ['**/vfx/**', '**/fx/**', '**/particles/**', '**/shaders/**', '**/*.vfx', '**/*.shader', '**/*.shadergraph', '**/*.hlsl', '**/*.compute'] },
  { department: 'animations', globs: ['**/animations/**', '**/animation/**', '**/anims/**', '**/rigs/**', '**/*.anim', '**/*.controller', '**/*.overridecontroller', '**/*.mask'] },
  { department: 'enemies', globs: ['**/enemies/**', '**/enemy/**', '**/bosses/**', '**/boss/**', '**/creatures/**', '**/monsters/**'] },
  { department: 'characters', globs: ['**/characters/**', '**/character/**', '**/player/**', '**/npcs/**', '**/npc/**', '**/heroes/**'] },
  { department: 'buildings', globs: ['**/buildings/**', '**/building/**', '**/architecture/**', '**/structures/**', '**/houses/**'] },
  { department: 'props', globs: ['**/props/**', '**/prop/**', '**/items/**', '**/pickups/**', '**/furniture/**'] },
  { department: 'environment', globs: ['**/environment/**', '**/environments/**', '**/terrain/**', '**/levels/**', '**/level/**', '**/scenes/**', '**/lighting/**', '**/skybox/**', '**/foliage/**', '**/*.unity', '**/*.terrainlayer'] },
  { department: 'lore', globs: ['**/lore/**', '**/story/**', '**/narrative/**', '**/dialogue/**', '**/dialogues/**', '**/dialog/**', '**/quests/**', '**/worldbuilding/**', '**/codex/**'] },
  { department: 'warehouse', globs: ['**/*.{fbx,blend,obj,glb,gltf,png,jpg,jpeg,tga,psd,exr,hdr,wav,mp3,ogg,ttf,otf}', '**/thirdparty/**', '**/third-party/**', '**/imports/**', '**/*.{unitypackage,dll}', '**/*.{mat,prefab,spriteatlas,physicmaterial,rendertexture}'] },
  { department: 'gameplay', globs: ['**/*.{cs,ts,tsx,js,mjs,gd,cpp,c,h,hpp,py,rs,lua,asmdef,json}', '**/scripts/**', '**/src/**'] },
  { department: 'hq', globs: ['**/*.{md,txt,docx,pdf}', '**/docs/**', '**/claude.md'] },
];

const AGENT_TYPE_RULES: { re: RegExp; department: DepartmentId }[] = [
  { re: /\b(qa|test|tester|review|reviewer|verify|verification)\b/i, department: 'qa' },
  { re: /\b(lore|writer|narrative|story)\b/i, department: 'lore' },
  { re: /\b(ui|ux|interface)\b/i, department: 'ui' },
  { re: /\b(vfx|shader|effects?)\b/i, department: 'vfx' },
  { re: /\b(anim|animation|animator)\b/i, department: 'animations' },
];

const TEST_COMMANDS = new Set(['vitest', 'jest']);
const BUILD_COMMANDS = new Set(['npm', 'npx', 'node', 'pnpm', 'yarn', 'bun', 'tsc', 'vite', 'dotnet', 'msbuild', 'cargo', 'rustc', 'make', 'cmake', 'python', 'python3', 'py', 'uv']);
const ASSET_COMMANDS = new Set(['blender', 'ffmpeg', 'magick']);

export interface ClassifyInput {
  toolName: string;
  target?: string | null;
  commandHead?: string | null;
  agentType?: string | null;
  projectRoot?: string | null;
  /** Folder-room projects (ADR-038): only the path rules decide; no game-specific heuristics. */
  strict?: boolean;
}

export function classifyDepartment(input: ClassifyInput, rules: PathRule[] = DEFAULT_PATH_RULES): DepartmentId {
  if (input.strict) {
    if (!input.target) return 'hq';
    const rel = relativeTo(input.target, input.projectRoot ?? null);
    for (const rule of rules) if (rule.globs.some((g) => matchGlob(rel, g))) return rule.department;
    return 'hq';
  }
  if (input.agentType) {
    const words = input.agentType.replace(/[-_:]/g, ' ');
    for (const r of AGENT_TYPE_RULES) if (r.re.test(words)) return r.department;
  }
  if (input.target) {
    const rel = relativeTo(input.target, input.projectRoot ?? null);
    for (const rule of rules) {
      if (rule.globs.some((g) => matchGlob(rel, g))) return rule.department;
    }
  }
  const head = input.commandHead ?? '';
  if (TEST_COMMANDS.has(head)) return 'qa';
  if (ASSET_COMMANDS.has(head)) return 'warehouse';
  if (BUILD_COMMANDS.has(head)) return 'gameplay';
  if (input.toolName.startsWith('mcp__') && /blender/i.test(input.toolName)) return 'warehouse';
  if (input.toolName.startsWith('mcp__') && /unity/i.test(input.toolName)) return 'gameplay';
  return 'hq';
}

/** Project rules first (in priority order), then the built-in rules. */
export function rulesWithProject(projectRules: DepartmentRule[]): PathRule[] {
  return [...projectRules.map((r) => ({ department: r.departmentId, globs: [r.pattern] })), ...DEFAULT_PATH_RULES];
}

export interface RuleExplanation {
  departmentId: DepartmentId;
  source: 'project' | 'default' | 'fallback';
  /** The matching project rule, or the matching built-in glob. */
  ruleId: string | null;
  pattern: string | null;
}

/** Which rule decides the department of a project-relative path (rule editor "test a path"). */
export function explainPath(relPath: string, projectRules: DepartmentRule[]): RuleExplanation {
  const rel = relPath.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
  for (const r of projectRules) {
    if (matchGlob(rel, r.pattern)) return { departmentId: r.departmentId, source: 'project', ruleId: r.id, pattern: r.pattern };
  }
  for (const rule of DEFAULT_PATH_RULES) {
    const g = rule.globs.find((x) => matchGlob(rel, x));
    if (g) return { departmentId: rule.department, source: 'default', ruleId: null, pattern: g };
  }
  return { departmentId: 'hq', source: 'fallback', ruleId: null, pattern: null };
}

/**
 * Path rules of a folder-room studio (ADR-038): every room with a linked folder claims everything below
 * it; deeper folders are checked first, so a room linked to a subfolder wins over its parent folder.
 */
export function layoutRules(layout: RoomLayout): PathRule[] {
  const depth = (f: string) => f.split('/').length;
  return layoutRooms(layout)
    .filter((r) => r.folder)
    .sort((a, b) => depth(b.folder!) - depth(a.folder!))
    .map((r) => ({ department: r.id, globs: [`${escapeGlob(r.folder!)}/**`] }));
}

/** Folder names may hold glob characters; match them literally. */
function escapeGlob(folder: string): string {
  return folder.replace(/[*?{}]/g, '?');
}
