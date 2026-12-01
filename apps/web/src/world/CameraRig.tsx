import { CameraControls } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import CameraControlsImpl from 'camera-controls';
import { useEffect, useRef } from 'react';
import { Plane, Raycaster, Vector2, Vector3, type Mesh } from 'three';
import { departmentPosition } from '@asm/world-kit';
import { useStore } from '../data/store.ts';
import { agentPositions } from './positions.ts';
import { UNASSIGNED_KEY, worldBounds, type WorldModel } from './model.ts';

/**
 * Orbit / pan / zoom camera that flies to the current selection whenever the store's
 * focusNonce changes: agent → department → city → whole world (B6). A selected agent is then
 * followed and kept in the centre (Director request, 2026-12-01) until the Director pans, uses the
 * wheel press, or the selection changes; orbiting and zooming keep following.
 */
export function CameraRig({ world }: { world: WorldModel }) {
  const controls = useRef<CameraControlsImpl>(null);
  const focusNonce = useStore((s) => s.focusNonce);
  const worldRef = useRef(world);
  worldRef.current = world;
  const first = useRef(true);
  const gl = useThree((s) => s.gl);
  const scene = useThree((s) => s.scene);
  const camera = useThree((s) => s.camera);
  /** Agent the camera follows, and when following starts (after the fly-in). */
  const follow = useRef<{ id: string | null; since: number }>({ id: null, since: 0 });
  const target = useRef(new Vector3());
  const clockRef = useRef(0);
  useFrame(({ clock }) => {
    clockRef.current = clock.elapsedTime;
  });

  useFrame(({ clock }, dt) => {
    const c = controls.current;
    const f = follow.current;
    if (!c || !f.id) return;
    if (useStore.getState().selectedAgentId !== f.id) {
      f.id = null;
      return;
    }
    const p = agentPositions.get(f.id);
    if (!p || clock.elapsedTime < f.since) return;
    c.getTarget(target.current);
    const k = 1 - Math.exp(-Math.min(dt, 0.1) * 6); // smooth, frame-rate independent catch-up
    const t = target.current;
    const goalY = p.y + 0.3; // the middle of the worker, not its feet
    if (Math.abs(p.x - t.x) + Math.abs(goalY - t.y) + Math.abs(p.z - t.z) < 1e-4) return;
    void c.moveTo(t.x + (p.x - t.x) * k, t.y + (goalY - t.y) * k, t.z + (p.z - t.z) * k, false);
  });

  // Wheel press orbits around the point under the cursor (Director's choice): the camera glides (same
  // angle and distance) until that point is centred on screen, and the drag orbits around it.
  useEffect(() => {
    const el = gl.domElement;
    const ray = new Raycaster();
    const ndc = new Vector2();
    const ground = new Plane(new Vector3(0, 1, 0), 0);
    const hit = new Vector3();
    const onDown = (e: PointerEvent) => {
      const c = controls.current;
      // Panning (right drag) or re-centring (wheel press) takes the camera back from the followed agent.
      if (e.button === 1 || e.button === 2) follow.current.id = null;
      if (e.button !== 1 || !c) return;
      const r = el.getBoundingClientRect();
      ndc.set(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      const target = ray.intersectObjects(scene.children, true).find((h) => {
        const m = (h.object as Mesh).material;
        return h.object.visible && !(Array.isArray(m) ? false : m?.visible === false);
      });
      const p = target?.point ?? ray.ray.intersectPlane(ground, hit);
      if (p) void c.moveTo(p.x, p.y, p.z, true); // glide so the point ends up centred, then orbit around it
    };
    el.addEventListener('pointerdown', onDown, { capture: true });
    return () => el.removeEventListener('pointerdown', onDown, { capture: true });
  }, [gl, scene, camera]);

  useEffect(() => {
    const c = controls.current;
    if (!c) return;
    const s = useStore.getState();
    const w = worldRef.current;
    const smooth = !first.current;
    first.current = false;

    const look = (tx: number, tz: number, dist: number) => {
      void c.setLookAt(tx + dist * 0.55, dist * 0.85, tz + dist * 0.8, tx, 0, tz, smooth);
    };

    follow.current.id = null;
    if (s.selectedAgentId) {
      const p = agentPositions.get(s.selectedAgentId);
      if (p) {
        look(p.x, p.z, 4.5);
        // Start following once the fly-in (smoothTime 0.6 s) has settled.
        follow.current = { id: s.selectedAgentId, since: clockRef.current + (smooth ? 0.8 : 0) };
        return;
      }
    }
    if (s.selectedDepartment?.cityKey) {
      const city = w.cities.find((x) => x.key === s.selectedDepartment!.cityKey);
      if (city) {
        const p = departmentPosition(city.layout, s.selectedDepartment.departmentId);
        return look(p.x, p.z, 7.5);
      }
    }
    const cityKey = s.city.kind === 'project' ? s.city.id : s.city.kind === 'unassigned' ? UNASSIGNED_KEY : null;
    const city = cityKey ? w.cities.find((x) => x.key === cityKey) : undefined;
    if (city) return look(city.layout.centerX, city.layout.centerZ, city.isDistrict ? 12 : 34);
    const b = worldBounds(w.cities);
    look(b.cx, b.cz, Math.max(18, b.radius * 1.5));
  }, [focusNonce, world.layoutKey]);

  return (
    <CameraControls
      ref={controls}
      makeDefault
      minDistance={2}
      maxDistance={220}
      maxPolarAngle={Math.PI / 2.15}
      smoothTime={0.6}
      dollyToCursor
      mouseButtons={MOUSE_BUTTONS}
    />
  );
}

// Director's choice (2026-11-30): left drag orbits, right drag pans, wheel-press drag orbits around the
// point under the cursor, wheel zooms. A plain left click still selects (camera-controls only acts on drag).
const MOUSE_BUTTONS = {
  left: CameraControlsImpl.ACTION.ROTATE,
  middle: CameraControlsImpl.ACTION.ROTATE,
  right: CameraControlsImpl.ACTION.TRUCK,
  wheel: CameraControlsImpl.ACTION.DOLLY,
};
