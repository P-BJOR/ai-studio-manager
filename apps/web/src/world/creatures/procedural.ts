import { BoxGeometry, type BufferGeometry, CylinderGeometry, SphereGeometry } from 'three';
import { PartBuilder } from '../campus/builder.ts';

/**
 * Placeholder studio workers (used until the Blender worker rig exists, ADR-027).
 * Two meshes per worker: the body (skin, trousers, shoes, hair as vertex colours) and the shirt,
 * which wears the agent's identity colour. `big` = an agent, `small` = an assistant (subagent)
 * carrying a tablet. Forward is +Z, feet on y = 0.
 */
export type CreatureKind = 'big' | 'small';

const SKIN = '#d9a882';
const HAIR = '#3b2f2a';
const TROUSERS = '#2f3642';
const SHOES = '#1f2329';

function worker(scale: number, tablet: boolean): { body: BufferGeometry; neon: BufferGeometry } {
  const body = new PartBuilder();
  const shirt = new PartBuilder();
  const k = scale;
  for (const s of [-1, 1]) {
    body.add('solid', new BoxGeometry(0.05 * k, 0.03 * k, 0.09 * k), SHOES, s * 0.035 * k, 0.015 * k, 0.012 * k);
    body.add('solid', new CylinderGeometry(0.027 * k, 0.03 * k, 0.2 * k, 8), TROUSERS, s * 0.035 * k, 0.13 * k, 0);
    // sleeves and hands, slightly forward as if holding something
    shirt.add('solid', new CylinderGeometry(0.022 * k, 0.025 * k, 0.17 * k, 8), '#fff', s * 0.092 * k, 0.355 * k, 0.012 * k, 0, -0.18, s * 0.12);
    body.add('solid', new SphereGeometry(0.022 * k, 8, 6), SKIN, s * 0.1 * k, 0.265 * k, 0.04 * k);
  }
  body.add('solid', new BoxGeometry(0.13 * k, 0.06 * k, 0.08 * k), TROUSERS, 0, 0.24 * k, 0);
  shirt.add('solid', new CylinderGeometry(0.078 * k, 0.066 * k, 0.2 * k, 12), '#fff', 0, 0.35 * k, 0, 0, 0, 0, 1, 1, 0.75);
  shirt.add('solid', new SphereGeometry(0.078 * k, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), '#fff', 0, 0.448 * k, 0, 0, 0, 0, 1, 0.35, 0.75);
  body.add('solid', new CylinderGeometry(0.024 * k, 0.026 * k, 0.04 * k, 8), SKIN, 0, 0.47 * k, 0);
  body.add('solid', new SphereGeometry(0.064 * k, 14, 10), SKIN, 0, 0.53 * k, 0.004 * k);
  body.add('solid', new SphereGeometry(0.068 * k, 14, 8, 0, Math.PI * 2, 0, Math.PI * 0.55), HAIR, 0, 0.545 * k, -0.008 * k);
  if (tablet) body.add('solid', new BoxGeometry(0.1 * k, 0.012 * k, 0.07 * k), '#262b33', 0, 0.28 * k, 0.07 * k, 0, -0.5);
  return { body: body.build().solid!, neon: shirt.build().solid! };
}

const cache = new Map<CreatureKind, { body: BufferGeometry; neon: BufferGeometry }>();

export function placeholderCreature(kind: CreatureKind): { body: BufferGeometry; neon: BufferGeometry } {
  let hit = cache.get(kind);
  if (!hit) {
    hit = kind === 'big' ? worker(1, false) : worker(0.8, true);
    cache.set(kind, hit);
  }
  return hit;
}

/** Placeholders are modelled at their final size. */
export const PLACEHOLDER_SCALE: Record<CreatureKind, number> = { big: 1, small: 1 };

/** Height of the top of the head, for status badges and labels. */
export const CREATURE_HEIGHT: Record<CreatureKind, number> = { big: 0.6, small: 0.48 };
