import { describe, expect, it } from 'vitest';
import { crateCount, crateKinds, CRATE_SLOTS } from './inventoryCrates.ts';

describe('Asset Review crates', () => {
  it('shows no crates for an empty inventory and fills up logarithmically', () => {
    expect(crateCount(0)).toBe(0);
    expect(crateCount(1)).toBe(1);
    expect(crateCount(100)).toBeLessThan(crateCount(10_000));
    expect(crateCount(1_000_000)).toBe(CRATE_SLOTS);
  });

  it('shares crates out by file kind', () => {
    const kinds = crateKinds({ files: 10_000, byKind: { mesh: { files: 6000, bytes: 0 }, texture: { files: 3000, bytes: 0 }, audio: { files: 1000, bytes: 0 } } });
    expect(kinds).toHaveLength(crateCount(10_000));
    expect(kinds.filter((k) => k === 'mesh').length).toBeGreaterThan(kinds.filter((k) => k === 'texture').length);
    expect(kinds[0]).toBe('mesh');
  });
});
