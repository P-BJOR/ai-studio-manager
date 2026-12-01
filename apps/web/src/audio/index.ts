import { useStore } from '../data/store.ts';
import { newMemory, planSound } from './plan.ts';
import { playSound } from './synth.ts';

/**
 * Plays the app's small sounds when the live data changes (V1.1, ADR-039). Silent until the first data
 * has been seen and for a moment after every reconnect, so history never makes noise.
 */
const SETTLE_MS = 1500;

export function startSounds(): void {
  const mem = newMemory();
  let armTimer: number | undefined;
  let connection = useStore.getState().connection;
  const arm = () => {
    window.clearTimeout(armTimer);
    mem.armed = false;
    armTimer = window.setTimeout(() => (mem.armed = true), SETTLE_MS);
  };
  // Browsers only start audio after a click or key press; this makes the first one count.
  const unlock = () => playSound('step', 0.0001);
  window.addEventListener('pointerdown', unlock, { once: true });
  window.addEventListener('keydown', unlock, { once: true });

  const check = () => {
    const s = useStore.getState();
    if (!s.loaded) return;
    const sound = planSound(mem, { blockers: s.blockers, tasks: s.tasks, delegations: s.delegations });
    if (sound && s.soundOn) playSound(sound, s.soundVolume);
  };
  useStore.subscribe((s, prev) => {
    if (s.connection !== connection) {
      connection = s.connection;
      if (connection === 'open') arm();
      else mem.armed = false;
    }
    if (s.loaded && !prev.loaded) arm();
    if (s.blockers !== prev.blockers || s.tasks !== prev.tasks || s.delegations !== prev.delegations || s.loaded !== prev.loaded) check();
  });
  if (useStore.getState().loaded) arm();
}
