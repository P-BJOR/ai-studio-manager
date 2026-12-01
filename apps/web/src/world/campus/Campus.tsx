import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import { DoubleSide, Object3D, type BufferGeometry, type InstancedMesh } from 'three';
import type { TreeSpec } from './builder.ts';
import type { CampusKit } from './campusKit.ts';
import type { CampusBuild } from './studio.ts';

/** The static campus: three merged meshes (solid, glass, LED/signage), plus instanced cherry trees. */
export function Campus({ build, kit }: { build: CampusBuild; kit: CampusKit | null }) {
  const { solid, glass, glow } = build.geometry;
  useEffect(
    () => () => {
      solid?.dispose();
      glass?.dispose();
      glow?.dispose();
    },
    [solid, glass, glow],
  );
  return (
    <group>
      {solid && (
        <mesh geometry={solid} castShadow receiveShadow>
          <meshStandardMaterial vertexColors roughness={0.62} metalness={0.08} />
        </mesh>
      )}
      {glow && (
        <mesh geometry={glow}>
          <meshBasicMaterial vertexColors toneMapped={false} />
        </mesh>
      )}
      {kit && build.trees.length > 0 && <Sakura kit={kit} trees={build.trees} />}
      {glass && (
        <mesh geometry={glass} renderOrder={2}>
          <meshStandardMaterial vertexColors transparent opacity={0.22} roughness={0.08} metalness={0.2} depthWrite={false} side={DoubleSide} />
        </mesh>
      )}
    </group>
  );
}

/** Cherry blossom trees from the Blender kit: one instanced draw call per tree model. */
function Sakura({ kit, trees }: { kit: CampusKit; trees: TreeSpec[] }) {
  const geometries = useMemo(() => [kit.get('tree_sakura_a_body'), kit.get('tree_sakura_b_body')], [kit]);
  useEffect(() => () => geometries.forEach((g) => g?.dispose()), [geometries]);
  return (
    <>
      {geometries.map((g, v) => (g ? <TreeInstances key={v} geometry={g} trees={trees.filter((t) => t.variant === v)} /> : null))}
    </>
  );
}

function TreeInstances({ geometry, trees }: { geometry: BufferGeometry; trees: TreeSpec[] }) {
  const ref = useRef<InstancedMesh>(null);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const o = new Object3D();
    trees.forEach((t, i) => {
      o.position.set(t.x, t.y, t.z);
      o.rotation.set(0, t.yaw, 0);
      o.scale.setScalar(t.scale);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    });
    mesh.count = trees.length;
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
  }, [trees]);
  if (trees.length === 0) return null;
  return (
    <instancedMesh ref={ref} args={[geometry, undefined, trees.length]} castShadow receiveShadow frustumCulled={false}>
      <meshStandardMaterial vertexColors roughness={0.75} />
    </instancedMesh>
  );
}
