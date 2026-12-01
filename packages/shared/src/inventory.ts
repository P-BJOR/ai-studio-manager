import type { DepartmentId } from './departments.ts';
import type { Provenance } from './state.ts';

/**
 * Project inventory (V0.4, ADR-031): what the read-only scanner found in a registered project.
 * The existence, size and modification time of a file are `observed` (read from disk); its
 * department is `inferred` (path rules). Demo projects get a generated inventory (`demo`).
 */
export const ASSET_KINDS = ['mesh', 'texture', 'audio', 'animation', 'material', 'scene', 'prefab', 'script', 'doc', 'data', 'other'] as const;
export type AssetKind = (typeof ASSET_KINDS)[number];

const KIND_BY_EXT: Record<string, AssetKind> = {};
const add = (kind: AssetKind, exts: string[]) => exts.forEach((e) => (KIND_BY_EXT[e] = kind));
add('mesh', ['fbx', 'blend', 'obj', 'glb', 'gltf', 'dae', '3ds', 'max', 'ma', 'mb', 'usd', 'usda', 'usdz', 'stl']);
add('texture', ['png', 'jpg', 'jpeg', 'tga', 'psd', 'exr', 'hdr', 'tif', 'tiff', 'bmp', 'gif', 'webp', 'dds', 'ktx2', 'svg']);
add('audio', ['wav', 'mp3', 'ogg', 'flac', 'aif', 'aiff', 'm4a']);
add('animation', ['anim', 'controller', 'overridecontroller', 'mask', 'playable', 'bvh']);
add('material', ['mat', 'shader', 'shadergraph', 'shadersubgraph', 'hlsl', 'cginc', 'compute', 'vfx', 'physicmaterial']);
add('scene', ['unity', 'umap', 'tscn', 'scene']);
add('prefab', ['prefab', 'uasset', 'tres']);
add('script', ['cs', 'ts', 'tsx', 'js', 'mjs', 'gd', 'cpp', 'c', 'h', 'hpp', 'py', 'rs', 'lua', 'shader_test', 'asmdef', 'uxml', 'uss']);
add('doc', ['md', 'txt', 'pdf', 'docx', 'rtf']);
add('data', ['json', 'yaml', 'yml', 'xml', 'csv', 'asset', 'ini', 'toml']);

/** Kind of an asset from its file extension (lower case, without the dot). */
export function assetKind(ext: string): AssetKind {
  return KIND_BY_EXT[ext.toLowerCase()] ?? 'other';
}

/** File types the app can preview in the browser (read-only, from inventory paths only). */
export const PREVIEW_IMAGE_EXTS = ['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp'] as const;
export const PREVIEW_MODEL_EXTS = ['glb', 'fbx', 'obj'] as const;
export const PREVIEW_AUDIO_EXTS = ['wav', 'mp3', 'ogg'] as const;
export const PREVIEW_MAX_BYTES = 50 * 1024 * 1024;

export function previewType(ext: string): 'image' | 'model' | 'audio' | null {
  const e = ext.toLowerCase();
  if ((PREVIEW_IMAGE_EXTS as readonly string[]).includes(e)) return 'image';
  if ((PREVIEW_MODEL_EXTS as readonly string[]).includes(e)) return 'model';
  if ((PREVIEW_AUDIO_EXTS as readonly string[]).includes(e)) return 'audio';
  return null;
}

export interface Asset {
  projectId: string;
  /** Path relative to the project root, forward slashes, original case. */
  path: string;
  kind: AssetKind;
  ext: string;
  size: number;
  mtime: number;
  departmentId: DepartmentId;
  provenance: Provenance;
}

export interface InventoryCount {
  files: number;
  bytes: number;
}

export interface InventorySummary {
  projectId: string;
  /** End of the last finished scan, or null before the first one. */
  scannedAt: number | null;
  scanning: boolean;
  files: number;
  bytes: number;
  /** True when the scan stopped at the file limit. */
  truncated: boolean;
  error: string | null;
  byDepartment: Partial<Record<DepartmentId, InventoryCount>>;
  byKind: Partial<Record<AssetKind, InventoryCount>>;
  /** Most recently modified files (newest first). */
  recent: Asset[];
  provenance: Provenance;
}

/** Per-project department rule (V0.4): checked in order before the built-in rules. */
export interface DepartmentRule {
  id: string;
  projectId: string;
  priority: number;
  /** Glob on the path relative to the project root, e.g. `Assets/Art/Heroes/**`. */
  pattern: string;
  departmentId: DepartmentId;
  createdAt: number;
}

/** A note the Director writes on the task board (stored in the app database only). */
export interface Note {
  id: string;
  projectId: string | null;
  departmentId: DepartmentId | null;
  text: string;
  status: 'open' | 'done';
  createdAt: number;
  updatedAt: number;
}

export interface AssetPage {
  total: number;
  assets: Asset[];
}
