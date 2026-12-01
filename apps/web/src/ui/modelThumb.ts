import {
  AmbientLight,
  Box3,
  DirectionalLight,
  Mesh,
  MeshStandardMaterial,
  PerspectiveCamera,
  Scene,
  Vector3,
  WebGLRenderer,
  type Object3D,
} from 'three';
import { FBXLoader } from 'three/examples/jsm/loaders/FBXLoader.js';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { OBJLoader } from 'three/examples/jsm/loaders/OBJLoader.js';

/**
 * Local thumbnails of 3D models (V0.4, ADR-031): one shared offscreen renderer draws each model
 * once into a 128 × 128 image. Loaded only when a model preview is first needed (not in the 2D bundle).
 */
const SIZE = 128;
const cache = new Map<string, Promise<string | null>>();
let renderer: WebGLRenderer | null = null;
let queue: Promise<unknown> = Promise.resolve();

function getRenderer(): WebGLRenderer {
  if (!renderer) {
    renderer = new WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    renderer.setSize(SIZE, SIZE, false);
  }
  return renderer;
}

async function load(url: string, ext: string): Promise<Object3D> {
  if (ext === 'glb') return (await new GLTFLoader().loadAsync(url)).scene;
  if (ext === 'fbx') return await new FBXLoader().loadAsync(url);
  return await new OBJLoader().loadAsync(url);
}

async function render(url: string, ext: string): Promise<string | null> {
  try {
    const model = await load(url, ext);
    const scene = new Scene();
    scene.add(new AmbientLight('#ffffff', 1.4));
    const sun = new DirectionalLight('#ffffff', 2.2);
    sun.position.set(2, 3, 4);
    scene.add(sun);
    // OBJ files without materials, and textures that cannot load, get a neutral clay look.
    model.traverse((o) => {
      const m = o as Mesh;
      if (m.isMesh && (!m.material || ext === 'obj')) m.material = new MeshStandardMaterial({ color: '#c9ced6', roughness: 0.7 });
    });
    scene.add(model);
    const box = new Box3().setFromObject(model);
    if (box.isEmpty()) return null;
    const size = box.getSize(new Vector3());
    const center = box.getCenter(new Vector3());
    const radius = Math.max(size.x, size.y, size.z) * 0.6 || 1;
    const camera = new PerspectiveCamera(35, 1, radius / 100, radius * 100);
    const dist = radius / Math.tan((35 * Math.PI) / 360);
    camera.position.copy(center).add(new Vector3(0.7, 0.55, 1).normalize().multiplyScalar(dist));
    camera.lookAt(center);
    const r = getRenderer();
    r.setClearColor('#000000', 0);
    r.render(scene, camera);
    const data = r.domElement.toDataURL('image/png');
    model.traverse((o) => {
      const m = o as Mesh;
      if (m.isMesh) m.geometry?.dispose();
    });
    return data;
  } catch {
    return null;
  }
}

/** Data URL of a thumbnail (cached per URL), or null when the model cannot be drawn. */
export function modelThumbnail(url: string, ext: string): Promise<string | null> {
  let hit = cache.get(url);
  if (!hit) {
    hit = queue.then(() => render(url, ext));
    queue = hit.catch(() => null);
    cache.set(url, hit);
  }
  return hit;
}
