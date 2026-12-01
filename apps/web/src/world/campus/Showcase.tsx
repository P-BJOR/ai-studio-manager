import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import { BufferAttribute, BufferGeometry, CylinderGeometry, Object3D, type InstancedMesh, type Points } from 'three';
import type { Showcase as ShowcaseData } from '@asm/shared';
import { PARK_HEIGHT } from '@asm/world-kit';
import type { CityModel } from '../model.ts';
import { cloneShowcase, DECOR_BUDGET, loadShowcaseModel, STATUE_BUDGET, type ShowcaseObject } from './showcaseModel.ts';
import { PEDESTAL, pedestalSpots } from './showcaseSpots.ts';

/**
 * Courtyard showcase (V1.1, ADR-039): a few drops over the fountain, the statue of the project's main
 * character on top of it, and small project models on pedestals. All of it is a handful of draw calls;
 * the drops are one point cloud updated with a few multiplications per frame.
 */

/** Studios whose fountain carries a statue (the jet is left out of the fountain there). */
export function statueKeys(showcase: Record<string, ShowcaseData | undefined>): Set<string> {
  return new Set(Object.entries(showcase).filter(([, s]) => s?.statue).map(([k]) => k));
}

export function Showcase({ cities, showcase }: { cities: CityModel[]; showcase: Record<string, ShowcaseData | undefined> }) {
  const studios = cities.filter((c) => !c.isDistrict);
  return (
    <>
      {studios.map((c) => (
        <Spray key={`spray:${c.key}`} x={c.layout.lounge.x} z={c.layout.lounge.z} statue={Boolean(showcase[c.key]?.statue)} />
      ))}
      {studios.map((c) => {
        const s = showcase[c.key];
        return s?.statue ? <Statue key={`statue:${c.key}:${s.statue.url}`} city={c} data={s} /> : null;
      })}
      <Decor studios={studios} showcase={showcase} />
    </>
  );
}

// ---- drops ----

const DROPS = 14;
const GRAVITY = 3.2;

/** A few slow drops: from the jet, or trickling off the upper basin when a statue stands there. */
function Spray({ x, z, statue }: { x: number; z: number; statue: boolean }) {
  const ref = useRef<Points>(null);
  const geometry = useMemo(() => {
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(DROPS * 3), 3));
    return g;
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  // Each drop has its own start time, direction and speed, fixed once.
  const drops = useMemo(
    () =>
      Array.from({ length: DROPS }, (_, i) => {
        const angle = (i / DROPS) * Math.PI * 2 + (i % 3) * 0.4;
        return { angle, phase: (i * 0.6180339) % 1, out: 0.16 + (i % 4) * 0.05, up: 0.85 + (i % 5) * 0.12 };
      }),
    [],
  );
  useFrame(({ clock }) => {
    const pos = ref.current?.geometry.getAttribute('position') as BufferAttribute | undefined;
    if (!pos) return;
    const t = clock.elapsedTime;
    const y0 = PARK_HEIGHT + (statue ? 0.5 : 0.96);
    const r0 = statue ? 0.5 : 0.02;
    const yEnd = PARK_HEIGHT + (statue ? 0.2 : 0.2);
    drops.forEach((d, i) => {
      const life = statue ? 0.55 : (d.up * 2) / GRAVITY; // seconds until it is back at the basin
      const u = (((t * 0.55 + d.phase) % 1) + 1) % 1;
      const s = u * life * 1.6;
      const out = statue ? 0.3 + d.out : d.out;
      const vy = statue ? 0.1 : d.up;
      const y = y0 + vy * s - 0.5 * GRAVITY * s * s;
      const r = r0 + out * s;
      pos.setXYZ(i, x + Math.cos(d.angle) * r, Math.max(y, yEnd - 0.05), z + Math.sin(d.angle) * r);
    });
    pos.needsUpdate = true;
  });
  return (
    <points ref={ref} geometry={geometry} frustumCulled={false}>
      <pointsMaterial color="#e3f4ff" size={0.045} sizeAttenuation transparent opacity={0.75} depthWrite={false} toneMapped={false} />
    </points>
  );
}

// ---- models ----

function useModel(url: string | null, ext: 'glb' | 'fbx' | 'obj' | null, budget: typeof STATUE_BUDGET): ShowcaseObject | null {
  const [model, setModel] = useState<ShowcaseObject | null>(null);
  useEffect(() => {
    let alive = true;
    setModel(null);
    if (url && ext) void loadShowcaseModel(url, ext, budget).then((m) => alive && setModel(m));
    return () => {
      alive = false;
    };
  }, [url, ext, budget]);
  return model;
}

/** The statue: turns slowly on the upper basin of the fountain. */
function Statue({ city, data }: { city: CityModel; data: ShowcaseData }) {
  const model = useModel(data.statue?.url ?? null, data.statue?.ext ?? null, STATUE_BUDGET);
  const object = useMemo(() => (model ? cloneShowcase(model) : null), [model]);
  const ref = useRef<Object3D>(null);
  useFrame((_, dt) => {
    if (ref.current) ref.current.rotation.y += dt * 0.25;
  });
  if (!object) return null;
  const { x, z } = city.layout.lounge;
  return (
    <group position={[x, PARK_HEIGHT + 0.44, z]}>
      <primitive ref={ref} object={object} />
    </group>
  );
}

/** Small models on round pedestals, in the order the server picked them. */
function Decor({ studios, showcase }: { studios: CityModel[]; showcase: Record<string, ShowcaseData | undefined> }) {
  const placed = useMemo(
    () =>
      studios.flatMap((c) => {
        const models = showcase[c.key]?.decor ?? [];
        return pedestalSpots(c.layout, models.length).map((spot, i) => ({ key: `${c.key}:${models[i]!.url}`, spot, model: models[i]! }));
      }),
    [studios, showcase],
  );
  return (
    <>
      <Pedestals spots={placed.map((p) => p.spot)} />
      {placed.map((p) => (
        <DecorModel key={p.key} spot={p.spot} url={p.model.url} ext={p.model.ext} />
      ))}
    </>
  );
}

function DecorModel({ spot, url, ext }: { spot: { x: number; y: number; z: number; yaw: number }; url: string; ext: 'glb' | 'fbx' | 'obj' }) {
  const model = useModel(url, ext, DECOR_BUDGET);
  const object = useMemo(() => (model ? cloneShowcase(model) : null), [model]);
  if (!object) return null;
  return (
    <group position={[spot.x, spot.y + PEDESTAL.height, spot.z]} rotation={[0, spot.yaw, 0]}>
      <primitive object={object} />
    </group>
  );
}

/** All pedestals of the campus in one instanced draw call. */
function Pedestals({ spots }: { spots: { x: number; y: number; z: number }[] }) {
  const ref = useRef<InstancedMesh>(null);
  const geometry = useMemo(() => new CylinderGeometry(PEDESTAL.radius * 0.88, PEDESTAL.radius, PEDESTAL.height, 20), []);
  useEffect(() => () => geometry.dispose(), [geometry]);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const o = new Object3D();
    spots.forEach((s, i) => {
      o.position.set(s.x, s.y + PEDESTAL.height / 2, s.z);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    });
    mesh.count = spots.length;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [spots]);
  if (spots.length === 0) return null;
  return (
    <instancedMesh key={spots.length} ref={ref} args={[geometry, undefined, spots.length]} castShadow receiveShadow frustumCulled={false}>
      <meshStandardMaterial color="#e6e2da" roughness={0.8} />
    </instancedMesh>
  );
}
