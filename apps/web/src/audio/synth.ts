import type { SoundName } from './plan.ts';

/**
 * The app's three sounds, synthesised with Web Audio: no audio files, nothing to license. Short, soft
 * and high; the master level is low, so the volume slider at 100 % is still gentle.
 */
let ctx: AudioContext | null = null;

function context(): AudioContext | null {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === 'suspended') void ctx.resume();
    return ctx;
  } catch {
    return null; // no audio device or blocked by the browser: stay silent
  }
}

const MASTER = 0.22;

function tone(c: AudioContext, out: AudioNode, at: number, freq: number, length: number, level: number, type: OscillatorType = 'sine'): void {
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(0.0001, at);
  gain.gain.exponentialRampToValueAtTime(level, at + 0.012);
  gain.gain.exponentialRampToValueAtTime(0.0001, at + length);
  osc.connect(gain).connect(out);
  osc.start(at);
  osc.stop(at + length + 0.05);
}

/** Notes (Hz) of the three sounds, so tests and the settings page can describe them. */
export const SOUND_NOTES: Record<SoundName, number[]> = {
  attention: [659.25, 987.77],
  step: [1568],
  done: [523.25, 659.25, 783.99, 1046.5],
};

/** Plays a sound at `volume` (0..1). Does nothing at volume 0 or when audio is unavailable. */
export function playSound(name: SoundName, volume: number): void {
  if (!(volume > 0)) return;
  const c = context();
  if (!c) return;
  const out = c.createGain();
  out.gain.value = MASTER * Math.min(1, volume);
  out.connect(c.destination);
  const t = c.currentTime + 0.02;
  if (name === 'attention') {
    // two soft rising notes: "something needs you"
    tone(c, out, t, 659.25, 0.32, 0.55);
    tone(c, out, t + 0.15, 987.77, 0.42, 0.5);
  } else if (name === 'step') {
    // one small pling
    tone(c, out, t, 1568, 0.24, 0.4);
    tone(c, out, t, 3136, 0.12, 0.07, 'triangle');
  } else {
    // a rising run and a bright chord that rings out: "all done"
    SOUND_NOTES.done.forEach((f, i) => tone(c, out, t + i * 0.085, f, 0.3, 0.42));
    for (const f of [1046.5, 1318.5, 1568]) tone(c, out, t + 0.36, f, 0.9, 0.3);
    tone(c, out, t + 0.46, 3135.96, 0.5, 0.1, 'triangle');
  }
  window.setTimeout(() => out.disconnect(), 2500);
}
