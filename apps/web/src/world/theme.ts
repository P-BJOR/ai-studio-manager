import type { AgentState } from '@asm/shared';
import type { BuildingStatus } from './model.ts';

/** Status colours: the same meaning in 2D and 3D. Amber and red are reserved for blocked and error. */
export const WORLD_COLORS = {
  cyan: '#22d3ee',
  violet: '#a78bfa',
  amber: '#fbbf24',
  red: '#f87171',
};

/** LED strip and door bar colour of a room per status. */
export const STATUS_EDGE: Record<BuildingStatus, string> = {
  idle: '#8d99a8',
  recent: WORLD_COLORS.violet,
  active: WORLD_COLORS.cyan,
  blocked: WORLD_COLORS.amber,
};

export const STATUS_LABEL: Record<BuildingStatus, { icon: string; text: string }> = {
  idle: { icon: '◌', text: 'Idle' },
  recent: { icon: '◐', text: 'Recent activity' },
  active: { icon: '●', text: 'Active' },
  blocked: { icon: '⚑', text: 'Blocked' },
};

export const AGENT_COLOR: Record<AgentState, string> = {
  idle: '#94a3b8',
  thinking: WORLD_COLORS.violet,
  working: WORLD_COLORS.cyan,
  waiting_for_director: WORLD_COLORS.amber,
  error: WORLD_COLORS.red,
  offline: '#475569',
};
