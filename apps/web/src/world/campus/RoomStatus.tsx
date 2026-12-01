import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { memo, useEffect, useMemo, useRef } from 'react';
import { AdditiveBlending, BufferAttribute, BufferGeometry, Color, PlaneGeometry, type Group } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FLOOR_HEIGHT } from '@asm/world-kit';
import type { DepartmentId } from '@asm/shared';
import { useHover } from '../labels.tsx';
import type { BuildingModel, BuildingStatus, CityModel } from '../model.ts';
import { livePings, nowSeconds } from '../pings.ts';
import { PartBuilder, type ScreenSpec } from './builder.ts';
import { DEPARTMENT_ACCENT, mix } from './palette.ts';
import type { RoomRef } from './studio.ts';
import { STATUS_EDGE } from '../theme.ts';

const F = FLOOR_HEIGHT;

interface Props {
  cities: CityModel[];
  rooms: RoomRef[];
  screens: ScreenSpec[];
  cityKeys: string[];
  /** Status-lit parts of the Blender room centrepieces (vertex ranges per room index). */
  roomNeon: { geometry: BufferGeometry | null; ranges: { room: number; start: number; count: number }[] };
  selected: { cityKey: string | null; departmentId: string } | null;
  onSelect(cityKey: string, building: BuildingModel): void;
}

/** Colour ranges of one room inside a merged geometry. */
interface Range {
  start: number;
  count: number;
}

function rangesOf(b: PartBuilder, groups: number[]): Range[] {
  const counts = b.parts.solid.map((g) => g.attributes.position!.count);
  const out: Range[] = [];
  let part = 0;
  let vertex = 0;
  for (const n of groups) {
    let count = 0;
    for (let k = 0; k < n; k++) count += counts[part + k]!;
    out.push({ start: vertex, count });
    vertex += count;
    part += n;
  }
  return out;
}

const STATUS_SCREEN: Record<BuildingStatus, string> = { idle: '#25303c', recent: '#48627f', active: '#bfe9ff', blocked: '#fbbf24' };
const STATUS_GLOW: Record<BuildingStatus, number> = { idle: 0, recent: 0.05, active: 0.09, blocked: 0.16 };

/**
 * Live room states (one draw call per layer): an LED strip around every room floor and a status bar
 * over its door, a soft floor glow, and all screens on the campus. Also the invisible pick slabs
 * that open the Department drawer, rotating amber beacons on blocked rooms, and the selection frame.
 */
function RoomStatusImpl({ cities, rooms, screens, cityKeys, roomNeon, selected, onSelect }: Props) {
  const layers = useMemo(() => {
    const strips = new PartBuilder();
    const glow = new PartBuilder();
    const stripGroups: number[] = [];
    for (const { room } of rooms) {
      const before = strips.parts.solid.length;
      const inset = 0.07;
      const x0 = room.minX + inset;
      const x1 = room.maxX - inset;
      const z0 = room.minZ + inset;
      const z1 = room.maxZ - inset;
      strips.beam('solid', '#fff', x0, z0, x1, z0, F + 0.001, 0.006, 0.035);
      strips.beam('solid', '#fff', x0, z1, x1, z1, F + 0.001, 0.006, 0.035);
      strips.beam('solid', '#fff', x0, z0, x0, z1, F + 0.001, 0.006, 0.035);
      strips.beam('solid', '#fff', x1, z0, x1, z1, F + 0.001, 0.006, 0.035);
      // Status bar over the doorway.
      const dx = room.door.x + room.door.dx * 0.5;
      const dz = room.door.z + room.door.dz * 0.5;
      strips.box('solid', '#fff', room.door.dx !== 0 ? 0.06 : 0.9, 0.05, room.door.dx !== 0 ? 0.9 : 0.06, dx, F + 0.42, dz);
      stripGroups.push(strips.parts.solid.length - before);
      glow.box('solid', '#fff', room.maxX - room.minX - 0.06, 0.003, room.maxZ - room.minZ - 0.06, room.x, F + 0.001, room.z);
    }
    const stripRanges = rangesOf(strips, stripGroups);
    const glowRanges = rangesOf(glow, rooms.map(() => 1));
    const screenGeos = screens.map((s) => {
      const g = new PlaneGeometry(s.w, s.h).toNonIndexed();
      g.deleteAttribute('uv');
      g.rotateY(s.yaw);
      g.translate(s.x, s.y, s.z);
      return g;
    });
    const screenGeo = screenGeos.length > 0 ? mergeGeometries(screenGeos) : null;
    for (const g of screenGeos) g.dispose();
    if (screenGeo) screenGeo.setAttribute('color', new BufferAttribute(new Float32Array(screenGeo.attributes.position!.count * 3), 3));
    return { strip: strips.build().solid, glow: glow.build().solid, stripRanges, glowRanges, screenGeo };
  }, [rooms, screens]);
  useEffect(
    () => () => {
      layers.strip?.dispose();
      layers.glow?.dispose();
      layers.screenGeo?.dispose();
    },
    [layers],
  );

  useEffect(() => () => roomNeon.geometry?.dispose(), [roomNeon]);

  // Status per room and activity per city, refreshed whenever the world changes.
  const statusOf = useMemo(() => {
    const byKey = new Map<string, BuildingModel>();
    for (const c of cities) for (const b of c.buildings) byKey.set(`${c.key}|${b.departmentId}`, b);
    return rooms.map((r) => byKey.get(`${r.cityKey}|${r.departmentId}`));
  }, [cities, rooms]);
  const activityOf = useMemo(() => cityKeys.map((k) => cities.find((c) => c.key === k)?.activity ?? 0), [cities, cityKeys]);
  const cityColorOf = useMemo(() => new Map(cities.map((c) => [c.key, c.color])), [cities]);

  const hoverId = useHover((s) => s.id);
  const flash = useRef(new Float32Array(rooms.length));
  useEffect(() => {
    flash.current = new Float32Array(rooms.length);
  }, [rooms]);
  const seenPings = useRef(0);
  const tmp = useMemo(() => new Color(), []);
  const white = useMemo(() => new Color('#ffffff'), []);
  const colors = useMemo(
    () => ({
      edge: Object.fromEntries(Object.entries(STATUS_EDGE).map(([k, v]) => [k, new Color(v)])) as Record<BuildingStatus, Color>,
      idleEdge: new Color('#8d99a8'),
      screen: Object.fromEntries(Object.entries(STATUS_SCREEN).map(([k, v]) => [k, new Color(v)])) as Record<BuildingStatus, Color>,
      accent: Object.fromEntries(Object.entries(DEPARTMENT_ACCENT).map(([k, v]) => [k, new Color(mix(v, '#e8f6ff', 0.55))])) as Record<DepartmentId, Color>,
      hallOff: new Color('#2a3440'),
      hallOn: new Color('#cfeaff'),
    }),
    [],
  );

  useFrame(({ clock }, dt) => {
    const t = clock.elapsedTime;
    // Tool-call pings flash the LED strip of the room where they happened.
    const pings = livePings(nowSeconds());
    const fresh = pings.filter((p) => p.start > seenPings.current);
    if (fresh.length > 0) seenPings.current = Math.max(...fresh.map((p) => p.start));
    for (const p of fresh) {
      rooms.forEach((r, i) => {
        if (r.main && Math.abs(r.room.x - p.x) < 0.3 && Math.abs(r.room.z - p.z) < 0.3) flash.current[i] = 1;
      });
    }
    const fl = flash.current;
    for (let i = 0; i < fl.length; i++) fl[i] = Math.max(0, fl[i]! - dt * 2);

    const pulse = (status: BuildingStatus) =>
      status === 'active' ? 0.8 + 0.2 * Math.sin(t * 3) : status === 'blocked' ? (Math.sin(t * 6) > 0 ? 1 : 0.35) : 1;

    const strip = layers.strip?.attributes.color as BufferAttribute | undefined;
    const glow = layers.glow?.attributes.color as BufferAttribute | undefined;
    rooms.forEach((r, i) => {
      const b = statusOf[i];
      const status: BuildingStatus = b?.status ?? 'idle';
      const hovered = hoverId === `b:${r.cityKey}:${r.departmentId}`;
      const isSelected = selected?.cityKey === r.cityKey && selected.departmentId === r.departmentId;
      if (strip) {
        tmp.copy(status === 'idle' ? colors.idleEdge : colors.edge[status]).multiplyScalar(pulse(status));
        if (hovered || isSelected) tmp.lerp(white, 0.45);
        if (fl[i]! > 0) tmp.lerp(white, fl[i]!);
        const range = layers.stripRanges[i]!;
        for (let v = range.start; v < range.start + range.count; v++) strip.setXYZ(v, tmp.r, tmp.g, tmp.b);
      }
      if (glow) {
        tmp.copy(colors.edge[status]).multiplyScalar(STATUS_GLOW[status] * pulse(status) + (hovered ? 0.04 : 0));
        const range = layers.glowRanges[i]!;
        for (let v = range.start; v < range.start + range.count; v++) glow.setXYZ(v, tmp.r, tmp.g, tmp.b);
      }
    });
    if (strip) strip.needsUpdate = true;
    if (glow) glow.needsUpdate = true;

    // Centrepiece lights: dim when idle, the department colour when active, amber blinking when blocked.
    const rn = roomNeon.geometry?.attributes.color as BufferAttribute | undefined;
    if (rn) {
      for (const { room, start, count } of roomNeon.ranges) {
        const r = rooms[room]!;
        const status: BuildingStatus = statusOf[room]?.status ?? 'idle';
        if (status === 'active') tmp.copy(r.departmentId === 'hq' ? tmp.set(mix(cityColorOf.get(r.cityKey) ?? '#38bdf8', '#ffffff', 0.3)) : colors.accent[r.departmentId]).multiplyScalar(1.1 + 0.25 * Math.sin(t * 3 + room));
        else if (status === 'blocked') tmp.copy(colors.edge.blocked).multiplyScalar(pulse('blocked') * 1.3);
        else if (status === 'recent') tmp.copy(colors.edge.recent).multiplyScalar(0.8);
        else tmp.set('#6f7f92');
        if (fl[room]! > 0) tmp.lerp(white, fl[room]!);
        for (let v = start; v < start + count; v++) rn.setXYZ(v, tmp.r, tmp.g, tmp.b);
      }
      rn.needsUpdate = true;
    }

    const sc = layers.screenGeo?.attributes.color as BufferAttribute | undefined;
    if (sc) {
      screens.forEach((s, k) => {
        if (s.room < 0) {
          const a = activityOf[-1 - s.room] ?? 0;
          tmp.copy(colors.hallOff).lerp(colors.hallOn, s.kind === 'board' ? 0.25 + 0.65 * a : Math.min(1, a * 1.4));
        } else {
          const r = rooms[s.room]!;
          const status: BuildingStatus = statusOf[s.room]?.status ?? 'idle';
          if (status === 'active' || (s.kind !== 'monitor' && status === 'recent')) {
            const base = s.kind === 'main' ? tmp.set(mix(cityColorOf.get(r.cityKey) ?? '#38bdf8', '#ffffff', 0.35)) : tmp.copy(colors.accent[r.departmentId]);
            base.multiplyScalar(status === 'active' ? 0.92 + 0.08 * Math.sin(t * 5 + k) : 0.55);
          } else {
            tmp.copy(colors.screen[status]).multiplyScalar(pulse(status));
          }
        }
        for (let v = k * 6; v < k * 6 + 6; v++) sc.setXYZ(v, tmp.r, tmp.g, tmp.b);
      });
      sc.needsUpdate = true;
    }
  });

  const byRoom = useMemo(() => {
    const byKey = new Map<string, BuildingModel>();
    for (const c of cities) for (const b of c.buildings) byKey.set(`${c.key}|${b.departmentId}`, b);
    return byKey;
  }, [cities]);

  const blocked = rooms.filter((r, i) => r.main && statusOf[i]?.status === 'blocked');
  const selectedRoom = selected ? rooms.find((r) => r.main && r.cityKey === selected.cityKey && r.departmentId === selected.departmentId) : undefined;

  return (
    <group>
      {layers.strip && (
        <mesh geometry={layers.strip}>
          <meshBasicMaterial vertexColors toneMapped={false} />
        </mesh>
      )}
      {layers.glow && (
        <mesh geometry={layers.glow}>
          <meshBasicMaterial vertexColors transparent blending={AdditiveBlending} depthWrite={false} toneMapped={false} />
        </mesh>
      )}
      {roomNeon.geometry && (
        <mesh geometry={roomNeon.geometry}>
          <meshBasicMaterial vertexColors toneMapped={false} />
        </mesh>
      )}
      {layers.screenGeo && (
        <mesh geometry={layers.screenGeo}>
          <meshBasicMaterial vertexColors toneMapped={false} />
        </mesh>
      )}
      {rooms.map((r) => (
        <RoomPicker key={`${r.cityKey}:${r.room.zone}`} roomRef={r} building={byRoom.get(`${r.cityKey}|${r.departmentId}`)} onSelect={onSelect} />
      ))}
      {blocked.map((r) => (
        <Beacon key={`${r.cityKey}:${r.departmentId}`} x={r.room.door.x + r.room.door.dx * 0.5} z={r.room.door.z + r.room.door.dz * 0.5} />
      ))}
      {selectedRoom && <SelectionFrame roomRef={selectedRoom} />}
    </group>
  );
}

export const RoomStatus = memo(RoomStatusImpl);

/** Invisible floor slab over a room: hover and click open the department (no draw call). */
function RoomPicker({ roomRef, building, onSelect }: { roomRef: RoomRef; building: BuildingModel | undefined; onSelect(cityKey: string, b: BuildingModel): void }) {
  const { room, cityKey, departmentId } = roomRef;
  const hoverId = `b:${cityKey}:${departmentId}`;
  return (
    <mesh
      position={[room.x, F + 0.02, room.z]}
      onClick={(e: ThreeEvent<MouseEvent>) => {
        e.stopPropagation();
        if (building) onSelect(cityKey, building);
      }}
      onPointerOver={(e) => {
        e.stopPropagation();
        useHover.getState().set(hoverId);
        document.body.style.cursor = 'pointer';
      }}
      onPointerOut={() => {
        if (useHover.getState().id === hoverId) useHover.getState().set(null);
        document.body.style.cursor = '';
      }}
    >
      <boxGeometry args={[room.maxX - room.minX, 0.04, room.maxZ - room.minZ]} />
      <meshBasicMaterial visible={false} />
    </mesh>
  );
}

/** Rotating amber warning light over the door of a blocked room. */
function Beacon({ x, z }: { x: number; z: number }) {
  const blade = useRef<Group>(null);
  useFrame(({ clock }) => {
    if (blade.current) blade.current.rotation.y = clock.elapsedTime * 5;
  });
  return (
    <group position={[x, F + 0.47, z]}>
      <mesh position={[0, 0.05, 0]}>
        <cylinderGeometry args={[0.06, 0.07, 0.1, 12]} />
        <meshBasicMaterial color="#fbbf24" toneMapped={false} />
      </mesh>
      <group ref={blade} position={[0, 0.05, 0]}>
        <mesh position={[0.25, 0, 0]}>
          <boxGeometry args={[0.5, 0.012, 0.08]} />
          <meshBasicMaterial color="#fbbf24" transparent opacity={0.35} depthWrite={false} toneMapped={false} />
        </mesh>
      </group>
    </group>
  );
}

function SelectionFrame({ roomRef }: { roomRef: RoomRef }) {
  const geometry = useMemo(() => {
    const b = new PartBuilder();
    const { room } = roomRef;
    const y = F + 0.008;
    b.beam('solid', '#fff', room.minX, room.minZ, room.maxX, room.minZ, y, 0.01, 0.05);
    b.beam('solid', '#fff', room.minX, room.maxZ, room.maxX, room.maxZ, y, 0.01, 0.05);
    b.beam('solid', '#fff', room.minX, room.minZ, room.minX, room.maxZ, y, 0.01, 0.05);
    b.beam('solid', '#fff', room.maxX, room.minZ, room.maxX, room.maxZ, y, 0.01, 0.05);
    return b.build().solid as BufferGeometry;
  }, [roomRef]);
  useEffect(() => () => geometry.dispose(), [geometry]);
  return (
    <mesh geometry={geometry}>
      <meshBasicMaterial color="#ffffff" toneMapped={false} />
    </mesh>
  );
}
