import { Canvas } from '@react-three/fiber';
import { Bloom, EffectComposer } from '@react-three/postprocessing';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { InventorySummary } from '@asm/shared';
import { roomInfo } from '../ui/rooms.ts';
import { departmentPosition, FLOOR_HEIGHT } from '@asm/world-kit';
import { useStore } from '../data/store.ts';
import { Campus } from './campus/Campus.tsx';
import { Grounds } from './campus/Grounds.tsx';
import { Showcase, statueKeys } from './campus/Showcase.tsx';
import { InventoryCrates } from './campus/InventoryCrates.tsx';
import { CAMPUS, HQ_ROOM_TITLE, ROOM_TITLE } from './campus/palette.ts';
import { RoomStatus } from './campus/RoomStatus.tsx';
import { loadCampusKit, type CampusKit } from './campus/campusKit.ts';
import { buildCampus, type CampusBuild } from './campus/studio.ts';
import { AgentLamps } from './creatures/AgentLamps.tsx';
import { Creature } from './creatures/Creature.tsx';
import { loadWorkerKit, type CreatureTemplate } from './creatures/creatureKit.ts';
import { CREATURE_HEIGHT } from './creatures/procedural.ts';
import { CameraRig } from './CameraRig.tsx';
import { LabelLayer, LabelProjector, useHover, type LabelItem } from './labels.tsx';
import { buildWorld, UNASSIGNED_KEY, worldBounds, type BuildingModel, type WorldModel } from './model.ts';
import { pushPing } from './pings.ts';
import { PerfProbe, perfSink } from './Perf.tsx';
import { AGENT_COLOR, STATUS_LABEL } from './theme.ts';

function hasWebGL(): boolean {
  try {
    const c = document.createElement('canvas');
    return Boolean(c.getContext('webgl2') ?? c.getContext('webgl'));
  } catch {
    return false;
  }
}

/** Pause rendering entirely while the window or tab is hidden (B5). */
function useVisible(): boolean {
  const [visible, setVisible] = useState(() => document.visibilityState !== 'hidden');
  useEffect(() => {
    const on = () => setVisible(document.visibilityState !== 'hidden');
    document.addEventListener('visibilitychange', on);
    return () => document.removeEventListener('visibilitychange', on);
  }, []);
  return visible;
}

export default function WorldView() {
  const state = useStore();
  const visible = useVisible();
  const [webgl] = useState(hasWebGL);
  // Blender kits (ADR-030); the campus renders procedurally until (or unless) they load.
  const [kit, setKit] = useState<CampusKit | null>(null);
  const [worker, setWorker] = useState<CreatureTemplate | null>(null);
  useEffect(() => {
    let alive = true;
    void loadCampusKit().then((k) => alive && setKit(k));
    void loadWorkerKit().then((w) => alive && setWorker(w));
    return () => {
      alive = false;
    };
  }, []);
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 10_000);
    return () => clearInterval(t);
  }, []);

  // Only the parts of the store that affect the world are dependencies.
  const world = useMemo(
    () => buildWorld(state, now),
    [state.projects, state.sessions, state.agents, state.blockers, state.activities, now], // eslint-disable-line react-hooks/exhaustive-deps
  );

  // The static campus is rebuilt only when studios are added or removed, or change colour.
  const statues = useMemo(() => statueKeys(state.showcase), [state.showcase]);
  const campusKey = world.cities.map((c) => `${c.key}:${c.color}:${c.layout.style}:${c.layout.rooms.map((r) => r.zone + r.departmentId).join('')}:${statues.has(c.key) ? 'S' : ''}`).join('|');
  const campus: CampusBuild = useMemo(() => buildCampus(world.cities, kit, statues), [campusKey, kit]); // eslint-disable-line react-hooks/exhaustive-deps
  const sun = useMemo(() => {
    const b = worldBounds(world.cities);
    return { cx: b.cx, cz: b.cz, r: b.radius + 14 };
  }, [campusKey]); // eslint-disable-line react-hooks/exhaustive-deps

  // Each new tool call flashes the room where it happened and sends a faint ring across the paving.
  const seenActivity = useRef<number | null>(null);
  useEffect(() => {
    const newest = state.activities[0]?.id ?? 0;
    if (seenActivity.current === null) {
      seenActivity.current = newest; // no burst for history on first load
      return;
    }
    const fresh = state.activities.filter((a) => a.id > seenActivity.current! && a.endedAt === null);
    seenActivity.current = Math.max(seenActivity.current, newest);
    for (const a of fresh.slice(0, 12)) {
      const cityKey = state.sessions[a.sessionId]?.projectId ?? UNASSIGNED_KEY;
      const city = world.cities.find((c) => c.key === cityKey);
      if (!city) continue;
      const p = city.isDistrict ? city.layout.lounge : departmentPosition(city.layout, a.departmentId);
      pushPing({ x: p.x, z: p.z, strength: 0.9, color: city.color });
    }
  }, [state.activities]); // eslint-disable-line react-hooks/exhaustive-deps

  const layoutOf = useMemo(() => new Map(world.cities.map((c) => [c.key, c.layout])), [world]);

  const selectBuilding = useCallback((cityKey: string, b: BuildingModel) => {
    useStore.getState().selectDepartment({ cityKey, departmentId: b.departmentId });
  }, []);
  const selectAgent = useCallback((id: string) => useStore.getState().selectAgent(id), []);
  const hoverId = useHover((s) => s.id);
  const labels = useMemo(
    () => buildLabels(world, campus, hoverId, state.selectedAgentId, state.selectedDepartment, state.inventories),
    [world, campus, hoverId, state.selectedAgentId, state.selectedDepartment, state.inventories],
  );

  if (!webgl) {
    return (
      <div className="world-fallback panel">
        <p>WebGL is not available in this browser, so the 3D campus cannot be shown.</p>
        <button onClick={() => state.setView('ops')}>Open the Ops view</button>
      </div>
    );
  }

  const sel = state.selectedDepartment;
  return (
    <div
      className="world"
      // Stop the browser's middle-click autoscroll so a wheel press can orbit the camera.
      onMouseDown={(e) => {
        if (e.button === 1) e.preventDefault();
      }}
      onAuxClick={(e) => e.preventDefault()}
    >
      <Canvas
        frameloop={visible ? 'always' : 'never'}
        dpr={[1, 1.5]}
        shadows
        gl={{ antialias: true, powerPreference: 'high-performance' }}
        camera={{ position: [14, 20, 22], fov: 45, near: 0.1, far: 600 }}
        onPointerMissed={() => useStore.setState({ selectedAgentId: null, selectedDepartment: null })}
      >
        <color attach="background" args={[CAMPUS.sky]} />
        <fog attach="fog" args={[CAMPUS.fog, 90, 320]} />
        <hemisphereLight args={['#eaf3ff', '#7d8a6a', 1.15]} />
        <directionalLight
          position={[sun.cx + sun.r * 0.45, sun.r * 1.1, sun.cz + sun.r * 0.7]}
          intensity={2.1}
          color="#fff4e2"
          castShadow
          shadow-mapSize={[2048, 2048]}
          shadow-bias={-0.0004}
          shadow-normalBias={0.02}
          shadow-camera-left={-sun.r}
          shadow-camera-right={sun.r}
          shadow-camera-top={sun.r}
          shadow-camera-bottom={-sun.r}
          shadow-camera-near={1}
          shadow-camera-far={sun.r * 4}
        >
          <object3D attach="target" position={[sun.cx, 0, sun.cz]} />
        </directionalLight>
        <Grounds cities={world.cities} islands={campus.islands} />
        <Campus build={campus} kit={kit} />
        <InventoryCrates slots={campus.crates} inventories={state.inventories} />
        <Showcase cities={world.cities} showcase={state.showcase} />
        <RoomStatus cities={world.cities} rooms={campus.rooms} screens={campus.screens} cityKeys={campus.cityKeys} roomNeon={campus.roomNeon} selected={sel} onSelect={selectBuilding} />

        {world.agents.map((a) => {
          const layout = layoutOf.get(a.cityKey);
          if (!layout) return null;
          return (
            <Creature
              key={a.agentId}
              agent={a}
              layout={layout}
              faceX={a.faceX}
              faceZ={a.faceZ}
              selected={state.selectedAgentId === a.agentId}
              template={worker ?? undefined}
              onSelect={selectAgent}
            />
          );
        })}
        <AgentLamps agents={world.agents} heights={worker ? { big: worker.height, small: worker.height * 0.8 } : CREATURE_HEIGHT} />
        <CameraRig world={world} />
        <LabelProjector />
        <PerfProbe />
        {state.glow && (
          <EffectComposer multisampling={0}>
            <Bloom mipmapBlur intensity={0.35} luminanceThreshold={0.85} luminanceSmoothing={0.15} />
          </EffectComposer>
        )}
      </Canvas>

      <LabelLayer items={labels} />

      <div className="world-toolbar">
        <button onClick={() => useStore.setState((s) => ({ selectedAgentId: null, selectedDepartment: null, city: { kind: 'all' }, focusNonce: s.focusNonce + 1 }))}>
          Overview
        </button>
        <button onClick={() => state.requestFocus()} title="Fly to the selected agent, department or studio">
          Focus selection
        </button>
        <label className="toggle">
          <input type="checkbox" checked={state.glow} onChange={(e) => state.setGlow(e.target.checked)} /> Glow
        </label>
        <label className="toggle">
          <input type="checkbox" checked={state.showPerf} onChange={(e) => state.setShowPerf(e.target.checked)} /> Performance
        </label>
      </div>

      {state.showPerf && <div className="world-perf" ref={(el) => void (perfSink.el = el)}>measuring…</div>}

      <div className="world-legend">
        {(['active', 'blocked', 'recent', 'idle'] as const).map((s) => (
          <span key={s} className={`legend-item status-${s}`}>
            <span aria-hidden="true">{STATUS_LABEL[s].icon}</span> {STATUS_LABEL[s].text}
          </span>
        ))}
        <span className="legend-item hint">Idle agents gather at the fountain · left-drag to orbit · right-drag to pan · wheel-press to orbit around the pointer · wheel to zoom · click to inspect</span>
      </div>
    </div>
  );
}

function buildLabels(
  world: WorldModel,
  campus: CampusBuild,
  hoverId: string | null,
  selectedAgentId: string | null,
  selectedDepartment: { cityKey: string | null; departmentId: string } | null,
  inventories: Record<string, InventorySummary>,
): LabelItem[] {
  const items: LabelItem[] = [];
  for (const city of world.cities) {
    items.push({
      id: `c:${city.key}`,
      // Studios: the sign stands at the open end of the horseshoe; the reception: at its door.
      x: city.isDistrict ? city.layout.entrance.x : city.layout.centerX,
      y: 1.1,
      z: city.isDistrict ? city.layout.entrance.z + 1.6 : city.layout.centerZ + city.layout.depth / 2 + 2.2,
      baseDistance: 26,
      className: `city-label ${city.isDemo ? 'demo' : ''}`,
      children: (
        <>
          <span className="city-swatch" style={{ background: city.color }} />
          {city.isDistrict ? 'Reception · Unassigned' : city.name}
          {city.isDemo && <span className="badge prov prov-demo">DEMO</span>}
          {city.blockers > 0 && <span className="wl-flag">⚑ {city.blockers}</span>}
        </>
      ),
    });
    for (const b of city.buildings) {
      const id = `b:${city.key}:${b.departmentId}`;
      const dept = roomInfo(city.rooms, b.departmentId);
      const roomFiles = city.rooms ? inventories[city.key]?.byDepartment[b.departmentId]?.files : b.departmentId === 'warehouse' ? inventories[city.key]?.files : undefined;
      const room = campus.rooms.find((r) => r.main && r.cityKey === city.key && r.departmentId === b.departmentId)?.room;
      const selected = selectedDepartment?.cityKey === city.key && selectedDepartment.departmentId === b.departmentId;
      const status = STATUS_LABEL[b.status];
      items.push({
        id,
        x: room ? room.x : b.x,
        y: FLOOR_HEIGHT + 0.85,
        z: room ? room.z : b.z,
        baseDistance: 12,
        className: `building-label status-${b.status} ${selected ? 'selected' : ''}`,
        children: (
          <>
            <span className="wl-icon">{status.icon}</span>
            <span className="wl-short">{dept.short}</span>
            {(hoverId === id || selected || b.status !== 'idle') && (
              <span className="wl-name" title={dept.name}>
                {city.rooms ? dept.name : ROOM_TITLE[b.departmentId]}
              </span>
            )}
            {b.agentCount > 0 && <span className="wl-count">{b.agentCount}</span>}
            {roomFiles !== undefined && inventories[city.key] && (
              <span className="wl-files" title="Files in the project inventory">
                {inventories[city.key]!.scanning ? 'scanning…' : `${roomFiles.toLocaleString()} files`}
              </span>
            )}
            {b.status === 'blocked' && <span className="wl-flag">BLOCKED</span>}
          </>
        ),
      });
    }
  }
  // Room signs inside headquarters.
  for (const r of campus.rooms) {
    const title = HQ_ROOM_TITLE[r.room.name];
    if (!title) continue;
    items.push({ id: `r:${r.cityKey}:${r.room.zone}`, x: r.room.x, y: FLOOR_HEIGHT + 0.6, z: r.room.z - 0.6, baseDistance: 9, className: 'room-sign', children: <>{title}</> });
  }
  for (const a of world.agents) {
    const shown = a.blocked || hoverId === `a:${a.agentId}` || selectedAgentId === a.agentId;
    if (!shown) continue;
    items.push({
      id: `a:${a.agentId}`,
      x: a.x,
      y: CREATURE_HEIGHT.big * a.scale + 0.25,
      z: a.z,
      followAgent: a.agentId,
      className: `agent-label ${a.blocked ? 'blocked' : ''}`,
      children: (
        <>
          <span style={{ color: AGENT_COLOR[a.state] }}>{a.blocked ? '⚑' : '●'}</span> {a.label}
        </>
      ),
    });
  }
  return items;
}
