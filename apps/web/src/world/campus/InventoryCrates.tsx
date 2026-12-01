import { useLayoutEffect, useMemo, useRef } from 'react';
import { BoxGeometry, Color, MeshStandardMaterial, Object3D, type InstancedMesh } from 'three';
import type { InventorySummary } from '@asm/shared';
import { crateKinds, KIND_COLOR } from './inventoryCrates.ts';
import type { CrateSlot } from './studio.ts';

/**
 * Live inventory in every studio's Asset Review room (V0.4): crates on the racks, more crates for
 * more files, coloured by file kind. One instanced draw call for the whole campus.
 */
export function InventoryCrates({ slots, inventories }: { slots: CrateSlot[]; inventories: Record<string, InventorySummary> }) {
  const ref = useRef<InstancedMesh>(null);
  const geometry = useMemo(() => {
    const g = new BoxGeometry(0.16, 0.13, 0.28);
    g.translate(0, 0.065, 0);
    return g;
  }, []);
  const material = useMemo(() => new MeshStandardMaterial({ roughness: 0.8 }), []);

  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const o = new Object3D();
    const c = new Color();
    const byCity = new Map<string, CrateSlot[]>();
    for (const s of slots) byCity.set(s.cityKey, [...(byCity.get(s.cityKey) ?? []), s]);
    let n = 0;
    for (const [cityKey, list] of byCity) {
      const inv = inventories[cityKey];
      const kinds = inv ? crateKinds(inv, list.length) : [];
      kinds.forEach((kind, i) => {
        const s = list[i]!;
        o.position.set(s.x, s.y, s.z);
        o.rotation.set(0, s.yaw + ((i * 37) % 7 - 3) * 0.02, 0);
        o.updateMatrix();
        mesh.setMatrixAt(n, o.matrix);
        mesh.setColorAt(n, c.set(KIND_COLOR[kind]));
        n += 1;
      });
    }
    mesh.count = n;
    mesh.instanceMatrix.needsUpdate = true;
    if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
  }, [slots, inventories]);

  if (slots.length === 0) return null;
  return <instancedMesh ref={ref} args={[geometry, material, slots.length]} castShadow frustumCulled={false} />;
}
