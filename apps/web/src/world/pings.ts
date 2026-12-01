/**
 * Short-lived ground pulses: every new tool call sends a ring out from the department where it
 * happened. Written by WorldView when activities arrive, read by the ground shader each frame.
 * Times are seconds on the performance clock, shared by writer and shader.
 */
export interface Ping {
  x: number;
  z: number;
  start: number;
  strength: number;
  color: string;
}

export const MAX_PINGS = 32;
export const PING_LIFETIME = 4;
const pings: Ping[] = [];

export const nowSeconds = (): number => performance.now() / 1000;

export function pushPing(p: Omit<Ping, 'start'>): void {
  pings.push({ ...p, start: nowSeconds() });
  if (pings.length > MAX_PINGS) pings.splice(0, pings.length - MAX_PINGS);
}

export function livePings(now = nowSeconds()): Ping[] {
  while (pings.length > 0 && now - pings[0]!.start > PING_LIFETIME) pings.shift();
  return pings;
}
