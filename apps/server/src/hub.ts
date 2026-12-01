import type { Delta, ServerMessage, Snapshot } from '@asm/shared';

export interface HubSocket {
  readyState: number;
  send(data: string): void;
  close(): void;
}

const OPEN = 1;

/** Batches deltas and fans them out to connected WebSocket clients. */
export class Hub {
  private readonly clients = new Set<HubSocket>();
  private pending: Delta[] = [];
  private timer: NodeJS.Timeout | null = null;
  private readonly flushMs: number;

  constructor(flushMs = 50) {
    this.flushMs = flushMs;
  }

  get size(): number {
    return this.clients.size;
  }

  add(socket: HubSocket, snapshot: Snapshot): void {
    this.clients.add(socket);
    this.sendTo(socket, { type: 'snapshot', data: snapshot });
  }

  remove(socket: HubSocket): void {
    this.clients.delete(socket);
  }

  push(deltas: Delta[]): void {
    if (deltas.length === 0) return;
    this.pending.push(...deltas);
    if (!this.timer) this.timer = setTimeout(() => this.flush(), this.flushMs);
  }

  /** Full refresh for every client (after bulk changes such as demo cleanup). */
  broadcastSnapshot(snapshot: Snapshot): void {
    this.pending = [];
    for (const c of this.clients) this.sendTo(c, { type: 'snapshot', data: snapshot });
  }

  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    if (this.pending.length === 0) return;
    const msg: ServerMessage = { type: 'deltas', deltas: this.pending };
    this.pending = [];
    for (const c of this.clients) this.sendTo(c, msg);
  }

  close(): void {
    if (this.timer) clearTimeout(this.timer);
    for (const c of this.clients) c.close();
    this.clients.clear();
  }

  private sendTo(socket: HubSocket, msg: ServerMessage): void {
    if (socket.readyState !== OPEN) return;
    try {
      socket.send(JSON.stringify(msg));
    } catch {
      this.clients.delete(socket);
    }
  }
}
