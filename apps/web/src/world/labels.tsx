import { useFrame, useThree } from '@react-three/fiber';
import type { ReactNode } from 'react';
import { create } from 'zustand';
import { Vector3 } from 'three';
import { agentPositions } from './positions.ts';

/**
 * World-anchored HTML labels without drei <Html>.
 * drei's Html creates a separate React root per label; under React 19 a re-mount races with the
 * deferred unmount and leaves labels empty. Here all labels live in the normal React tree as one
 * overlay, and a single useFrame projects their anchors to screen space and writes transforms.
 */
export interface LabelItem {
  id: string;
  x: number;
  y: number;
  z: number;
  /** Follow a moving agent marker instead of the fixed position (y is added as height). */
  followAgent?: string;
  /** World distance at which the label is drawn at 100 % size. */
  baseDistance?: number;
  className?: string;
  children: ReactNode;
}

interface Anchor {
  item: LabelItem;
  el: HTMLElement | null;
}

const anchors = new Map<string, Anchor>();

/** Which 3D object the pointer is over (shared by meshes and the label layer). */
export const useHover = create<{ id: string | null; set(id: string | null): void }>()((set) => ({
  id: null,
  set: (id) => set({ id }),
}));

export function LabelLayer({ items }: { items: LabelItem[] }) {
  return (
    <div className="world-labels" aria-hidden="true">
      {items.map((item) => (
        <div
          key={item.id}
          className={`world-label ${item.className ?? ''}`}
          style={{ display: 'none' }}
          ref={(el) => {
            if (el) anchors.set(item.id, { item, el });
            else anchors.delete(item.id);
          }}
        >
          {item.children}
        </div>
      ))}
    </div>
  );
}

const v = new Vector3();

export function LabelProjector() {
  const camera = useThree((s) => s.camera);
  const size = useThree((s) => s.size);
  useFrame(() => {
    for (const { item, el } of anchors.values()) {
      if (!el) continue;
      const follow = item.followAgent ? agentPositions.get(item.followAgent) : undefined;
      if (follow) v.set(follow.x, follow.y + item.y, follow.z);
      else v.set(item.x, item.y, item.z);
      const distance = camera.position.distanceTo(v);
      v.project(camera);
      if (v.z > 1 || v.z < -1 || Math.abs(v.x) > 1.2 || Math.abs(v.y) > 1.2) {
        el.style.display = 'none';
        continue;
      }
      const sx = ((v.x + 1) / 2) * size.width;
      const sy = ((1 - v.y) / 2) * size.height;
      const scale = Math.min(1.1, Math.max(0.45, (item.baseDistance ?? 10) / distance));
      el.style.display = '';
      // Far away: only icon + short code, so the overview stays readable.
      el.classList.toggle('far', scale < 0.8);
      el.style.transform = `translate3d(${sx.toFixed(1)}px, ${sy.toFixed(1)}px, 0) translate(-50%, -50%) scale(${scale.toFixed(3)})`;
      el.style.zIndex = String(Math.max(1, Math.round(10000 - distance * 10)));
    }
  });
  return null;
}
