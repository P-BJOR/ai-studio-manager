import type { BufferGeometry, Mesh } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

/**
 * Original Blender campus kit (assets/blender/asm_campus_v1.blend, scene Kit, collection KIT_Static →
 * /models/campus_kit_v1.glb, ADR-030). Meshes carry their own vertex colours (COLOR_0).
 *   room_<department>_body / _neon   unique centrepiece of every department room (`_neon` = status light)
 *   arch_<piece>_body / _neon        futuristic architecture: canopy, crown, pod, fin, bridge, lamp
 *                                    (`_neon` = LED trim in the studio colour)
 *   tree_sakura_a_body, tree_sakura_b_body   cherry blossom trees
 * Origins at the base centre, fronts towards +Z. Missing pieces fall back to procedural geometry.
 */
export const CAMPUS_KIT_URL = '/models/campus_kit_v1.glb';

export interface CampusKit {
  /** A fresh copy of a kit geometry, or null when the kit has no such piece. */
  get(name: string): BufferGeometry | null;
  has(name: string): boolean;
}

let pending: Promise<CampusKit | null> | null = null;

export function loadCampusKit(): Promise<CampusKit | null> {
  pending ??= (async () => {
    if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('kit') === '0') return null;
    try {
      const gltf = await new GLTFLoader().loadAsync(CAMPUS_KIT_URL);
      const map = new Map<string, BufferGeometry>();
      gltf.scene.traverse((o) => {
        const m = o as Mesh;
        if (m.isMesh) map.set(m.name, m.geometry);
      });
      return {
        get: (name) => map.get(name)?.clone() ?? null,
        has: (name) => map.has(name),
      };
    } catch (err) {
      console.warn('AI Studio Manager: campus kit not loaded, using procedural geometry', err);
      return null;
    }
  })();
  return pending;
}
