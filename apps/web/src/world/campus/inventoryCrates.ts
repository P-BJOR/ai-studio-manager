import { ASSET_KINDS, type AssetKind, type InventorySummary } from '@asm/shared';

/** Crates per Asset Review room when the inventory is full (racks: 2 × 3 levels × 2 crates). */
export const CRATE_SLOTS = 12;

/** How many crates to show: none for an empty inventory, then logarithmic up to full at ~30 000 files. */
export function crateCount(files: number, slots = CRATE_SLOTS): number {
  if (files <= 0) return 0;
  return Math.max(1, Math.min(slots, Math.round((slots * Math.log10(files + 1)) / 4.5)));
}

/** Kind of every visible crate, shared out in proportion to the files per kind (largest remainder). */
export function crateKinds(summary: Pick<InventorySummary, 'files' | 'byKind'>, slots = CRATE_SLOTS): AssetKind[] {
  const n = crateCount(summary.files, slots);
  if (n === 0) return [];
  const kinds = ASSET_KINDS.map((k) => ({ k, files: summary.byKind[k]?.files ?? 0 })).filter((x) => x.files > 0);
  const total = kinds.reduce((s, x) => s + x.files, 0) || 1;
  const shares = kinds.map((x) => ({ k: x.k, exact: (x.files / total) * n }));
  const out = shares.map((x) => ({ k: x.k, count: Math.floor(x.exact), rest: x.exact - Math.floor(x.exact) }));
  let left = n - out.reduce((s, x) => s + x.count, 0);
  for (const x of [...out].sort((a, b) => b.rest - a.rest)) {
    if (left <= 0) break;
    x.count += 1;
    left -= 1;
  }
  return out.sort((a, b) => b.count - a.count).flatMap((x) => Array<AssetKind>(x.count).fill(x.k));
}

/** Crate colours per kind (muted, distinct from the status colours). */
export const KIND_COLOR: Record<AssetKind, string> = {
  mesh: '#c8734f',
  texture: '#4f86c6',
  audio: '#7cb87a',
  animation: '#d4687a',
  material: '#7357e0',
  scene: '#3c9a5f',
  prefab: '#b48659',
  script: '#5b6b7d',
  doc: '#d9cfb6',
  data: '#8a939e',
  other: '#6e4f37',
};
