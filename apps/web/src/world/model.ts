import { visibleDepartments, westIds, type Agent, type AgentState, type DepartmentId, type RoomLayout } from '@asm/shared';
import {
  activityIntensity,
  agentIdentityColor,
  agentSlotOffsets,
  buildCityLayout,
  campusCenters,
  followerColor,
  worldToCell,
  type Cell,
  cityColor,
  DISTRICT_COLOR,
  departmentPosition,
  hashString,
  loungePosition,
  hqLobbyPosition,
  HQ_LOBBY_RADIUS,
  type CityLayout,
} from '@asm/world-kit';
import type { LiveState } from '../data/reduce.ts';

export const UNASSIGNED_KEY = 'unassigned';
/** Group key for agents gathering in the lounge instead of a department room. */
const LOUNGE = 'lounge';
/** Group key for general HQ work, done in the HQ lobby (the Director's office is the lead's). */
const HQ_LOBBY = 'hq-lobby';
const HOUR = 60 * 60 * 1000;
/** Window for "recent" tool calls feeding the city activity level (ground waves). */
const ACTIVITY_WINDOW = 3 * 60 * 1000;

export type BuildingStatus = 'idle' | 'recent' | 'active' | 'blocked';

export interface BuildingModel {
  departmentId: DepartmentId;
  x: number;
  y: number;
  z: number;
  status: BuildingStatus;
  agentCount: number;
  recentCount: number;
}

export interface CityModel {
  key: string;
  name: string;
  isDemo: boolean;
  isDistrict: boolean;
  /** Identity colour of the studio (facade accents, signage, label). */
  color: string;
  layout: CityLayout;
  /** The studio's rooms (folders, ADR-038); null: the classic twelve game rooms. */
  rooms: RoomLayout | null;
  buildings: BuildingModel[];
  blockers: number;
  /** 0..1 activity level: working/thinking agents and tool calls in the last 3 minutes. Drives the ground waves. */
  activity: number;
}

export interface AgentModel {
  agentId: string;
  cityKey: string;
  /** Department room the agent works in; null in the lounge (no task) or the reception. */
  departmentId: DepartmentId | null;
  state: AgentState;
  isMain: boolean;
  label: string;
  blocked: boolean;
  /** Identity colour: a shade of the city colour for agents; the agent's shade for its followers. */
  color: string;
  /** Subagents follow their (live) main agent instead of standing at a department. */
  followAgentId: string | null;
  /** Position in the parent's following formation (0 = closest). */
  followIndex: number;
  /** Stand position (for followers: the parent's stand position, refined at runtime). */
  x: number;
  y: number;
  z: number;
  /** Floor cell the stand position is on (path-finding target). */
  cell: Cell;
  /** Point the agent faces while standing: the team table of its room, or the fountain. */
  faceX: number;
  faceZ: number;
  /** Clothing (ADR-030): art wing (west arm), tech wing (east arm), or the HQ lead's coat. */
  outfit: Outfit;
  /** Body scale: 1 for agents, 0.8 for assistants, 1.25 for the HQ lead. */
  scale: number;
}

export type Outfit = 'art' | 'tech' | 'lead';

/** Departments on the west arm of the horseshoe (art and content); the east arm is design and tech. */
const ART_WING: ReadonlySet<DepartmentId> = new Set(['warehouse', 'characters', 'enemies', 'props', 'buildings', 'environment']);

/**
 * Outfit by the department the agent belongs to (also while it rests at the fountain): the main agent
 * of headquarters wears the lead's coat, the art wing and the tech wing each have their own clothing.
 * HQ subagents and agents without a department dress like the tech wing.
 */
export function outfitFor(departmentId: DepartmentId | null, isMain: boolean, artWing: ReadonlySet<DepartmentId> = ART_WING): Outfit {
  if (departmentId === 'hq' && isMain) return 'lead';
  if (departmentId && artWing.has(departmentId)) return 'art';
  return 'tech';
}

export const LEAD_SCALE = 1.25;
export const ASSISTANT_SCALE = 0.8;

export interface WorldModel {
  cities: CityModel[];
  agents: AgentModel[];
  /** Signature of the layout; changes only when cities are added or removed. */
  layoutKey: string;
}

/** Project order is stable: real projects by creation time, then demo projects, then the unassigned district. */
export function orderedCityKeys(state: LiveState): { key: string; name: string; isDemo: boolean; seed: number; color: string; rooms: RoomLayout | null }[] {
  const projects = Object.values(state.projects).sort((a, b) => Number(a.isDemo) - Number(b.isDemo) || a.createdAt - b.createdAt || a.id.localeCompare(b.id));
  return [
    ...projects.map((p, i) => ({ key: p.id, name: p.name, isDemo: p.isDemo, seed: p.citySeed, color: cityColor(i), rooms: p.layout ?? null })),
    { key: UNASSIGNED_KEY, name: 'Unassigned district', isDemo: false, seed: hashString(UNASSIGNED_KEY), color: DISTRICT_COLOR, rooms: null },
  ];
}

/** Pure projection of live state into renderable world data. */
export function buildWorld(state: LiveState, now = Date.now()): WorldModel {
  const keys = orderedCityKeys(state);
  const campus = campusCenters(keys.length - 1);
  const centers = [...campus.projects, campus.reception];
  const openBlockerAgents = new Set(Object.values(state.blockers).filter((b) => b.closedAt === null).map((b) => b.agentId));

  const cityOfSession = (sessionId: string): string => state.sessions[sessionId]?.projectId ?? UNASSIGNED_KEY;
  const liveAgents = Object.values(state.agents).filter((a) => a.state !== 'offline' && state.sessions[a.sessionId]);

  const cities: CityModel[] = keys.map((k, i) => {
    const isDistrict = k.key === UNASSIGNED_KEY;
    const layout = buildCityLayout(k.key, centers[i]!, k.seed, isDistrict ? 'district' : 'project', k.rooms);
    const here = liveAgents.filter((a) => cityOfSession(a.sessionId) === k.key);
    const recent = state.activities.filter((a) => now - a.startedAt < HOUR && cityOfSession(a.sessionId) === k.key);
    const recentCalls = recent.filter((a) => now - a.startedAt < ACTIVITY_WINDOW).length;
    const score =
      here.filter((a) => a.state === 'working').length +
      here.filter((a) => a.state === 'thinking').length * 0.5 +
      here.filter((a) => a.state === 'waiting_for_director').length * 0.3 +
      recentCalls * 0.25;
    const buildings: BuildingModel[] = isDistrict
      ? []
      : visibleDepartments(k.rooms).map((id) => {
          const working = here.filter((a) => a.departmentId === id && a.state !== 'idle');
          const blocked = working.some((a) => openBlockerAgents.has(a.agentId));
          const recentCount = recent.filter((a) => a.departmentId === id).length;
          const pos = departmentPosition(layout, id);
          return {
            departmentId: id,
            ...pos,
            status: blocked ? 'blocked' : working.length > 0 ? 'active' : recentCount > 0 ? 'recent' : 'idle',
            agentCount: working.length,
            recentCount,
          };
        });
    return {
      key: k.key,
      name: k.name,
      isDemo: k.isDemo,
      isDistrict,
      color: k.color,
      layout,
      rooms: k.rooms,
      buildings,
      blockers: here.filter((a) => openBlockerAgents.has(a.agentId)).length,
      activity: activityIntensity(score),
    };
  });

  // Main agents (and subagents whose parent is gone) stand around the team table of their department room.
  // Agents without a task gather in the lounge of the production hall; the reception holds unassigned sessions.
  const byCity = new Map(cities.map((c) => [c.key, c]));
  const liveIds = new Set(liveAgents.map((a) => a.agentId));
  const isFollower = (a: Agent) => !a.isMain && a.parentAgentId !== null && liveIds.has(a.parentAgentId);
  const groups = new Map<string, Agent[]>();
  for (const a of liveAgents) {
    if (isFollower(a)) continue;
    const cityKey = cityOfSession(a.sessionId);
    const city = byCity.get(cityKey);
    if (!city) continue;
    // The HQ lead keeps the Director's office, also when idle; other HQ work happens in the lobby (ADR-032).
    const lead = !city.isDistrict && outfitFor(a.departmentId, a.isMain, westIds(city.rooms)) === 'lead';
    const work = a.departmentId ?? 'hq';
    const dept = city.isDistrict ? LOUNGE : lead ? 'hq' : a.state === 'idle' ? LOUNGE : work === 'hq' ? HQ_LOBBY : work;
    const g = `${cityKey}|${dept}`;
    const list = groups.get(g) ?? [];
    list.push(a);
    groups.set(g, list);
  }

  const agents: AgentModel[] = [];
  const byId = new Map<string, AgentModel>();
  const labelOf = (a: Agent) => {
    const session = state.sessions[a.sessionId];
    return a.isMain ? session?.name || `Session ${a.sessionId.slice(0, 8)}` : `${a.agentType ?? 'Subagent'}`;
  };
  for (const [g, list] of groups) {
    const [cityKey, dept] = g.split('|') as [string, DepartmentId | typeof LOUNGE | typeof HQ_LOBBY];
    const city = byCity.get(cityKey)!;
    const base = dept === LOUNGE ? loungePosition(city.layout) : dept === HQ_LOBBY ? hqLobbyPosition(city.layout) : departmentPosition(city.layout, dept);
    list.sort((a, b) => Number(b.isMain) - Number(a.isMain) || a.agentId.localeCompare(b.agentId));
    const offsets = agentSlotOffsets(list.length, dept === LOUNGE ? city.layout.gatherRadius : dept === HQ_LOBBY ? HQ_LOBBY_RADIUS : undefined);
    list.forEach((a, i) => {
      const m: AgentModel = {
        agentId: a.agentId,
        cityKey,
        departmentId: dept === LOUNGE ? null : dept === HQ_LOBBY ? 'hq' : dept,
        state: a.state,
        isMain: a.isMain,
        label: labelOf(a),
        blocked: openBlockerAgents.has(a.agentId),
        color: agentIdentityColor(city.color, a.isMain ? a.agentId : (a.parentAgentId ?? a.agentId)),
        followAgentId: null,
        followIndex: 0,
        x: base.x + offsets[i]!.x,
        y: base.y,
        z: base.z + offsets[i]!.z,
        cell: worldToCell(base.x + offsets[i]!.x, base.z + offsets[i]!.z),
        faceX: base.x,
        faceZ: base.z,
        outfit: outfitFor(a.departmentId, a.isMain, westIds(city.rooms)),
        scale: a.isMain ? (outfitFor(a.departmentId, true, westIds(city.rooms)) === 'lead' ? LEAD_SCALE : 1) : ASSISTANT_SCALE,
      };
      agents.push(m);
      byId.set(m.agentId, m);
    });
  }

  // Followers: same shade as their agent, in formation behind it (positions refined per frame).
  const followers = liveAgents.filter(isFollower).sort((a, b) => a.startedAt - b.startedAt || a.agentId.localeCompare(b.agentId));
  const counts = new Map<string, number>();
  for (const a of followers) {
    const parent = byId.get(a.parentAgentId!);
    if (!parent) continue;
    const index = counts.get(parent.agentId) ?? 0;
    counts.set(parent.agentId, index + 1);
    agents.push({
      agentId: a.agentId,
      cityKey: parent.cityKey,
      departmentId: parent.departmentId,
      state: a.state,
      isMain: false,
      label: labelOf(a),
      blocked: openBlockerAgents.has(a.agentId),
      color: followerColor(parent.color),
      followAgentId: parent.agentId,
      followIndex: index,
      x: parent.x,
      y: parent.y,
      z: parent.z,
      cell: parent.cell,
      faceX: parent.faceX,
      faceZ: parent.faceZ,
      outfit: outfitFor(a.departmentId ?? parent.departmentId, false, westIds(byCity.get(parent.cityKey)?.rooms)),
      scale: ASSISTANT_SCALE,
    });
  }

  return { cities, agents, layoutKey: cities.map((c) => `${c.key}:${c.layout.depth}`).join('|') };
}

export function worldBounds(cities: CityModel[]): { cx: number; cz: number; radius: number } {
  if (cities.length === 0) return { cx: 0, cz: 0, radius: 6 };
  const xs = cities.map((c) => c.layout.centerX);
  const zs = cities.map((c) => c.layout.centerZ);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cz = (Math.min(...zs) + Math.max(...zs)) / 2;
  const radius = Math.max(...cities.map((c) => Math.hypot(c.layout.centerX - cx, c.layout.centerZ - cz) + c.layout.radius));
  return { cx, cz, radius };
}
