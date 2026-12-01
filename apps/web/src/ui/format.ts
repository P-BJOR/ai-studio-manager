import { useEffect, useState } from 'react';
import type { Agent, AgentState, BlockerKind, Session } from '@asm/shared';

export function useNow(intervalMs = 1000): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), intervalMs);
    return () => clearInterval(t);
  }, [intervalMs]);
  return now;
}

export function relTime(ts: number | null | undefined, now: number): string {
  if (!ts) return '—';
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 5) return 'now';
  if (s < 60) return `${s}s ago`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h}h ago`;
  return `${Math.round(h / 24)}d ago`;
}

export function shortId(id: string): string {
  return id.replace(/^demo-(agent-)?/, '').slice(0, 8);
}

export function agentLabel(agent: Agent, session: Session | undefined): string {
  if (agent.isMain) return session?.name || `Session ${shortId(agent.sessionId)}`;
  return `${agent.agentType ?? 'Subagent'} · ${shortId(agent.agentId)}`;
}

export function fileName(path: string | null): string {
  if (!path) return '';
  const parts = path.replace(/\\/g, '/').split('/');
  return parts.at(-1) || path;
}

export const STATE_LABEL: Record<AgentState, string> = {
  idle: 'Idle',
  thinking: 'Thinking',
  working: 'Working',
  waiting_for_director: 'Waiting for you',
  error: 'Error',
  offline: 'Offline',
};

export const STATE_ICON: Record<AgentState, string> = {
  idle: '◌',
  thinking: '◐',
  working: '●',
  waiting_for_director: '⚑',
  error: '✖',
  offline: '○',
};

export const BLOCKER_LABEL: Record<BlockerKind, string> = {
  permission: 'Needs permission',
  idle_waiting: 'Waiting for input',
  tool_failure_streak: 'Repeated failures',
  stop_failure: 'Turn failed',
};

export function entrypointLabel(e: string | null): string {
  if (!e) return '';
  if (e === 'claude-desktop') return 'Desktop';
  if (e === 'cli') return 'CLI';
  return e;
}
