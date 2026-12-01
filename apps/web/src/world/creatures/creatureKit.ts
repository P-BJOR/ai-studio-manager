import { Box3, SkinnedMesh, type AnimationClip, type Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Pose } from './motion.ts';

/**
 * Rigged Blender office worker (assets/blender/asm_campus_v1.blend → /models/workers_v1.glb, ADR-030).
 * Contract:
 *   - root object `worker` (armature) with skinned meshes `worker_base_body` (skin, hair, trousers,
 *     shoes) and per outfit `worker_<outfit>_body` (fixed colours) and `worker_<outfit>_neon` (the
 *     garment, tinted with the agent's identity colour); outfits: art, tech, lead
 *   - animation clips `worker_<pose>`: idle, walk, work, wait, alert
 * At load the base body is merged into each outfit body, so a worker costs two draw calls.
 * Feet on y = 0, forward +Z (Blender −Y), 1 unit = one floor cell.
 */
export const WORKER_URL = '/models/workers_v1.glb';
export const OUTFITS = ['art', 'tech', 'lead'] as const;

export interface CreatureTemplate {
  root: Object3D;
  clips: Partial<Record<Pose, AnimationClip>>;
  height: number;
}

const POSES: Pose[] = ['idle', 'walk', 'work', 'wait', 'alert'];
let pending: Promise<CreatureTemplate | null> | null = null;

export function loadWorkerKit(): Promise<CreatureTemplate | null> {
  pending ??= (async () => {
    if (typeof location !== 'undefined' && new URLSearchParams(location.search).get('kit') === '0') return null;
    try {
      const gltf = await new GLTFLoader().loadAsync(WORKER_URL);
      const root = gltf.scene.getObjectByName('worker');
      const base = gltf.scene.getObjectByName('worker_base_body') as SkinnedMesh | undefined;
      if (!root || !base?.isSkinnedMesh) throw new Error('worker rig missing');
      for (const outfit of OUTFITS) {
        const body = gltf.scene.getObjectByName(`worker_${outfit}_body`) as SkinnedMesh | undefined;
        if (!body?.isSkinnedMesh) continue;
        const merged = mergeGeometries([base.geometry, body.geometry]);
        if (!merged) continue;
        const mesh = new SkinnedMesh(merged, body.material);
        mesh.name = `worker_${outfit}_body`;
        body.parent!.add(mesh);
        mesh.bind(body.skeleton, body.bindMatrix);
        body.removeFromParent();
      }
      base.removeFromParent();
      root.position.set(0, 0, 0);
      root.updateMatrixWorld(true);
      const clips: Partial<Record<Pose, AnimationClip>> = {};
      for (const pose of POSES) {
        const clip = gltf.animations.find((a) => a.name === `worker_${pose}`);
        if (clip) clips[pose] = clip;
      }
      const box = new Box3().setFromObject(root);
      return { root, clips, height: Math.max(0.1, box.max.y) };
    } catch (err) {
      console.warn('AI Studio Manager: worker rig not loaded, using placeholders', err);
      return null;
    }
  })();
  return pending;
}
