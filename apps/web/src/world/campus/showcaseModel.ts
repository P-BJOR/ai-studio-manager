import { Box3, Color, LoadingManager, MeshStandardMaterial, Object3D, Vector3, type Material, type Mesh } from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';
import type { ShowcaseExt } from '@asm/shared';

/**
 * Loads a project model for the courtyard (V1.1, ADR-039): read-only from the server, parsed here,
 * scaled to a fixed height and stood on its base. Heavy models are skipped, so a project with huge
 * meshes can never cost the campus its frame rate.
 */
export interface Budget {
  /** Largest number of triangles the model may have. */
  triangles: number;
  /** Largest number of separate meshes (each is a draw call). */
  meshes: number;
  /** Height the model is scaled to (world units). */
  height: number;
}

export const STATUE_BUDGET: Budget = { triangles: 40_000, meshes: 20, height: 1.15 };
export const DECOR_BUDGET: Budget = { triangles: 12_000, meshes: 8, height: 0.55 };

export interface ShowcaseObject {
  object: Object3D;
  triangles: number;
}

// Textures of FBX and OBJ files live next to the model in the project, which the browser must not
// fetch: every outside request gets an empty picture, and the model keeps its colours.
const BLANK = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
const manager = () => {
  const m = new LoadingManager();
  m.setURLModifier((url) => (url.startsWith('data:') || url.startsWith('blob:') ? url : BLANK));
  return m;
};

const cache = new Map<string, Promise<ShowcaseObject | null>>();
let queue: Promise<unknown> = Promise.resolve();

/** Parses the file with the loader of its type. */
async function parse(buffer: ArrayBuffer, ext: ShowcaseExt): Promise<Object3D> {
  if (ext === 'glb') return (await new GLTFLoader(manager()).parseAsync(buffer, '')).scene;
  if (ext === 'fbx') return new FBXLoader(manager()).parse(buffer, '');
  return new OBJLoader(manager()).parse(new TextDecoder().decode(buffer));
}

function claySafe(material: Material | Material[] | undefined): MeshStandardMaterial {
  const first = Array.isArray(material) ? material[0] : material;
  const color = (first as { color?: Color } | undefined)?.color;
  return new MeshStandardMaterial({ color: color ? color.clone() : new Color('#c9ced6'), roughness: 0.7 });
}

function prepare(raw: Object3D, ext: ShowcaseExt, budget: Budget): ShowcaseObject | null {
  let triangles = 0;
  let meshes = 0;
  const drop: Object3D[] = [];
  raw.traverse((o) => {
    const m = o as Mesh;
    if ((o as { isLight?: boolean }).isLight || (o as { isCamera?: boolean }).isCamera) drop.push(o);
    if (!m.isMesh) return;
    meshes += 1;
    const g = m.geometry;
    triangles += g.index ? g.index.count / 3 : (g.attributes.position?.count ?? 0) / 3;
    if (ext !== 'glb') m.material = claySafe(m.material);
  });
  if (triangles === 0 || triangles > budget.triangles || meshes > budget.meshes) return null;
  drop.forEach((o) => o.removeFromParent());
  raw.updateMatrixWorld(true);
  const box = new Box3().setFromObject(raw);
  if (box.isEmpty()) return null;
  const size = box.getSize(new Vector3());
  if (!(size.y > 0)) return null;
  const scale = budget.height / size.y;
  const center = box.getCenter(new Vector3());
  // A wrapper keeps the model's own transform and puts its base at the origin, centred.
  const holder = new Object3D();
  raw.position.x -= center.x;
  raw.position.y -= box.min.y;
  raw.position.z -= center.z;
  const inner = new Object3D();
  inner.add(raw);
  inner.scale.setScalar(scale);
  holder.add(inner);
  return { object: holder, triangles };
}

/** Loads one model (cached per URL); resolves to null when it fails or is over budget. Models load one at a time. */
export function loadShowcaseModel(url: string, ext: ShowcaseExt, budget: Budget): Promise<ShowcaseObject | null> {
  const key = `${url}|${budget.height}`;
  let hit = cache.get(key);
  if (!hit) {
    hit = queue.then(async () => {
      try {
        const res = await fetch(url);
        if (!res.ok) return null;
        return prepare(await parse(await res.arrayBuffer(), ext), ext, budget);
      } catch {
        return null;
      }
    });
    queue = hit.catch(() => null);
    cache.set(key, hit);
  }
  return hit;
}

/** A copy that shares the loaded geometry and materials. */
export function cloneShowcase(o: ShowcaseObject): Object3D {
  return o.object.clone(true);
}
