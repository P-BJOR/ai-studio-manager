import { hashString } from './rng.ts';

export interface Hsl {
  h: number; // 0..360
  s: number; // 0..1
  l: number; // 0..1
}

export function hexToHsl(hex: string): Hsl {
  const h = hex.replace('#', '');
  const r = parseInt(h.slice(0, 2), 16) / 255;
  const g = parseInt(h.slice(2, 4), 16) / 255;
  const b = parseInt(h.slice(4, 6), 16) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l };
  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
  let hue = max === r ? (g - b) / d + (g < b ? 6 : 0) : max === g ? (b - r) / d + 2 : (r - g) / d + 4;
  hue *= 60;
  return { h: hue, s, l };
}

export function hslToHex({ h, s, l }: Hsl): string {
  const hue = (((h % 360) + 360) % 360) / 360;
  const f = (n: number) => {
    const k = (n + hue * 12) % 12;
    const a = s * Math.min(l, 1 - l);
    const c = l - a * Math.max(-1, Math.min(k - 3, 9 - k, 1));
    return Math.round(c * 255)
      .toString(16)
      .padStart(2, '0');
  };
  return `#${f(0)}${f(8)}${f(4)}`;
}

/**
 * Identity colour of a main agent: a shade of its city colour (hue shifted up to ±35°, lightness varied),
 * so agents of one city belong together but stay distinguishable. In a grey city (the unassigned
 * district) the hue comes from the agent id instead. Amber/red hues (35°-60°, 345°-15°) are skipped:
 * they are reserved for "blocked" and "error".
 */
export function agentIdentityColor(cityColor: string, agentId: string): string {
  const base = hexToHsl(cityColor);
  const hash = hashString(agentId);
  const grey = base.s < 0.15;
  let h = grey ? hash % 360 : base.h + ((hash % 71) - 35);
  h = ((h % 360) + 360) % 360;
  if (h >= 345 || h < 15) h = (h + 30) % 360; // away from red
  if (h >= 35 && h < 60) h += 30; // away from amber
  const l = 0.55 + ((hash >>> 8) % 20) / 100; // 0.55..0.74
  return hslToHex({ h, s: Math.max(0.7, base.s), l });
}

/** Followers (subagents) wear the same shade as their agent, slightly lighter. */
export function followerColor(parentColor: string): string {
  const c = hexToHsl(parentColor);
  return hslToHex({ h: c.h, s: c.s, l: Math.min(0.85, c.l + 0.1) });
}

/** 0..1 activity level from a raw score; saturates smoothly (score 4 ≈ 0.63, 10 ≈ 0.92). */
export function activityIntensity(score: number): number {
  return score <= 0 ? 0 : 1 - Math.exp(-score / 4);
}
