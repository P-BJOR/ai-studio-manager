import { describe, expect, it } from 'vitest';
import { CARD_WIDTH, placeCard, TUTORIAL_STEPS } from './tutorial.ts';

describe('tutorial', () => {
  it('starts and ends with a centred card and explains every main area', () => {
    expect(TUTORIAL_STEPS[0]!.target).toBeUndefined();
    expect(TUTORIAL_STEPS.at(-1)!.target).toBeUndefined();
    const targets = TUTORIAL_STEPS.map((s) => s.target).filter(Boolean);
    for (const t of ['.world', '.cities', '.agents', '.view-tabs', '.demo-controls', '.settings-button']) expect(targets).toContain(t);
    for (const s of TUTORIAL_STEPS) expect(s.body.length).toBeGreaterThan(0);
  });

  it('places the card to the right, then left, then below, then above the target', () => {
    expect(placeCard({ left: 10, top: 100, width: 200, height: 300 }, 200, 1600, 900)).toEqual({ left: 224, top: 100 });
    expect(placeCard({ left: 1300, top: 100, width: 290, height: 300 }, 200, 1600, 900)).toEqual({ left: 1300 - 14 - CARD_WIDTH, top: 100 });
    expect(placeCard({ left: 0, top: 50, width: 1600, height: 300 }, 200, 1600, 900)).toEqual({ left: 12, top: 364 });
    expect(placeCard({ left: 0, top: 500, width: 1600, height: 390 }, 200, 1600, 900)).toEqual({ left: 12, top: 286 });
  });

  it('stays inside the viewport when nothing fits or there is no target', () => {
    const big = placeCard({ left: 0, top: 0, width: 1600, height: 900 }, 300, 1600, 900);
    expect(big.left).toBeGreaterThanOrEqual(12);
    expect(big.top + 300).toBeLessThanOrEqual(900 - 12);
    expect(placeCard(null, 200, 1000, 800)).toEqual({ left: 330, top: 300 });
    expect(placeCard(null, 200, 300, 800).left).toBe(12);
  });
});
