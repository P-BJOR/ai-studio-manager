import { api } from './api.ts';
import { useStore } from './store.ts';

/**
 * Keeps the courtyard showcase of every real project up to date (V1.1, ADR-039): fetched when a scan of
 * the project has finished (the inventory changed), and again after the Director changes a choice.
 */
export function startShowcaseSync(): void {
  const seen = new Map<string, number>();
  const sync = () => {
    const s = useStore.getState();
    for (const p of Object.values(s.projects)) {
      if (p.isDemo) continue;
      const inv = s.inventories[p.id];
      if (!inv || inv.scanning || inv.scannedAt === null || seen.get(p.id) === inv.scannedAt) continue;
      seen.set(p.id, inv.scannedAt);
      void api
        .showcase(p.id)
        .then((x) => useStore.getState().setShowcase(p.id, x))
        .catch(() => seen.delete(p.id));
    }
  };
  useStore.subscribe(sync);
  sync();
}
