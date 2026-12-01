import { create } from 'zustand';
import type { DepartmentId, ServerMessage, Showcase } from '@asm/shared';
import { emptyState, reduceMessage, type LiveState } from './reduce.ts';

export type ConnectionStatus = 'connecting' | 'open' | 'closed';
export type CityFilter = { kind: 'all' } | { kind: 'project'; id: string } | { kind: 'unassigned' };
export type ViewMode = 'city' | 'ops' | 'board' | 'command';
/** cityKey: a project id, 'unassigned', or null for "all cities" (2D aggregate). */
export interface DepartmentSelection {
  cityKey: string | null;
  departmentId: DepartmentId;
}

interface UiState {
  connection: ConnectionStatus;
  view: ViewMode;
  city: CityFilter;
  selectedAgentId: string | null;
  selectedDepartment: DepartmentSelection | null;
  showOffline: boolean;
  showPerf: boolean;
  glow: boolean;
  /** Incremented to ask the 3D camera to fly to the current selection. */
  focusNonce: number;
  /** Project whose department rules are open in the rule editor (V0.4). */
  rulesProjectId: string | null;
  openRules(projectId: string | null): void;
  /** Settings drawer (V1.0). */
  settingsOpen: boolean;
  openSettings(open: boolean): void;
  /** Courtyard showcase per project (V1.1): statue and pedestal models. */
  showcase: Record<string, Showcase>;
  setShowcase(projectId: string, showcase: Showcase): void;
  /** Sounds (V1.1): on/off and level 0..1, remembered on this computer. */
  soundOn: boolean;
  soundVolume: number;
  setSoundOn(on: boolean): void;
  setSoundVolume(volume: number): void;
  /** Guided tour (V1.0); seen is remembered on this computer. */
  tutorialOpen: boolean;
  tutorialSeen: boolean;
  openTutorial(open: boolean): void;
  /** Delegation shown in the command center (V0.5). */
  selectedDelegationId: string | null;
  openDelegation(id: string | null): void;
  setView(view: ViewMode): void;
  setCity(city: CityFilter): void;
  selectAgent(id: string | null): void;
  selectDepartment(sel: DepartmentSelection | null): void;
  setShowOffline(v: boolean): void;
  setShowPerf(v: boolean): void;
  setGlow(v: boolean): void;
  requestFocus(): void;
}

// Per-viewer conveniences only; the page must work without storage.
function readPref<T extends string>(key: string, allowed: readonly T[], fallback: T): T {
  try {
    const v = localStorage.getItem(key);
    return v && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
  } catch {
    return fallback;
  }
}
function readNumber(key: string, fallback: number): number {
  try {
    const v = Number(localStorage.getItem(key));
    return localStorage.getItem(key) !== null && Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : fallback;
  } catch {
    return fallback;
  }
}
function writePref(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    // storage unavailable
  }
}

export const useStore = create<LiveState & UiState>()((set) => ({
  ...emptyState,
  connection: 'connecting',
  view: readPref<ViewMode>('asm.view', ['city', 'ops', 'board', 'command'], 'city'),
  city: { kind: 'all' },
  selectedAgentId: null,
  selectedDepartment: null,
  showOffline: false,
  showPerf: readPref('asm.perf', ['on', 'off'], 'off') === 'on',
  glow: readPref('asm.glow', ['on', 'off'], 'off') === 'on',
  focusNonce: 0,
  rulesProjectId: null,
  selectedDelegationId: null,
  settingsOpen: false,
  showcase: {},
  setShowcase: (projectId, showcase) => set((s) => ({ showcase: { ...s.showcase, [projectId]: showcase } })),
  soundOn: readPref('asm.sound', ['on', 'off'], 'on') === 'on',
  soundVolume: readNumber('asm.volume', 0.5),
  setSoundOn: (soundOn) => {
    writePref('asm.sound', soundOn ? 'on' : 'off');
    set({ soundOn });
  },
  setSoundVolume: (v) => {
    const soundVolume = Math.max(0, Math.min(1, v));
    writePref('asm.volume', String(soundVolume));
    set({ soundVolume });
  },
  tutorialOpen: false,
  tutorialSeen: readPref('asm.tutorial', ['done', 'new'], 'new') === 'done',
  openTutorial: (open) => {
    if (open) {
      // The tour explains the campus view, so it starts there with no drawer open.
      writePref('asm.view', 'city');
      set({ tutorialOpen: true, view: 'city', selectedAgentId: null, selectedDepartment: null, rulesProjectId: null, settingsOpen: false });
    } else {
      writePref('asm.tutorial', 'done');
      set({ tutorialOpen: false, tutorialSeen: true });
    }
  },
  openSettings: (settingsOpen) => set(settingsOpen ? { settingsOpen, selectedAgentId: null, selectedDepartment: null, rulesProjectId: null } : { settingsOpen }),
  openDelegation: (selectedDelegationId) => {
    writePref('asm.view', 'command');
    set({ selectedDelegationId, view: 'command', selectedAgentId: null, selectedDepartment: null, rulesProjectId: null });
  },
  openRules: (rulesProjectId) => set({ rulesProjectId, selectedAgentId: null, selectedDepartment: null, settingsOpen: false }),
  setView: (view) => {
    writePref('asm.view', view);
    set({ view });
  },
  setCity: (city) => set((s) => ({ city, focusNonce: s.focusNonce + 1 })),
  selectAgent: (selectedAgentId) => set((s) => ({ selectedAgentId, selectedDepartment: null, rulesProjectId: null, settingsOpen: false, focusNonce: s.focusNonce + 1 })),
  selectDepartment: (selectedDepartment) => set((s) => ({ selectedDepartment, selectedAgentId: null, rulesProjectId: null, settingsOpen: false, focusNonce: s.focusNonce + 1 })),
  setShowOffline: (showOffline) => set({ showOffline }),
  setShowPerf: (showPerf) => {
    writePref('asm.perf', showPerf ? 'on' : 'off');
    set({ showPerf });
  },
  setGlow: (glow) => {
    writePref('asm.glow', glow ? 'on' : 'off');
    set({ glow });
  },
  requestFocus: () => set((s) => ({ focusNonce: s.focusNonce + 1 })),
}));

let socket: WebSocket | null = null;
let retryMs = 500;

export function connect(): void {
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  useStore.setState({ connection: 'connecting' });
  socket = new WebSocket(`${proto}://${location.host}/ws`);
  socket.onopen = () => {
    retryMs = 500;
    useStore.setState({ connection: 'open' });
  };
  socket.onmessage = (e: MessageEvent<string>) => {
    let msg: ServerMessage;
    try {
      msg = JSON.parse(e.data) as ServerMessage;
    } catch {
      return;
    }
    useStore.setState((s) => reduceMessage(s, msg));
  };
  socket.onclose = () => {
    useStore.setState({ connection: 'closed' });
    socket = null;
    setTimeout(connect, retryMs);
    retryMs = Math.min(retryMs * 2, 10_000);
  };
}
