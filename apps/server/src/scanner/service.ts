import { assetKind, DEPARTMENT_IDS, type Asset, type Delta, type DepartmentId, type Project } from '@asm/shared';
import { classifyDepartment } from '../projector/departments.ts';
import type { Projector } from '../projector/projector.ts';
import type { Repo } from '../store/repo.ts';
import { scanProject } from './scanner.ts';

/**
 * Keeps the inventory of every registered project up to date (V0.4, ADR-031): scans on start, on
 * registration, on request and every `intervalMs`; one scan per project at a time. Demo projects
 * get a generated inventory instead (they have no folder on disk).
 */
export class ScanService {
  private readonly repo: Repo;
  private readonly projector: Projector;
  private readonly push: (deltas: Delta[]) => void;
  private readonly running = new Map<string, Promise<void>>();
  private timer: NodeJS.Timeout | null = null;
  readonly maxFiles: number;

  constructor(repo: Repo, projector: Projector, push: (deltas: Delta[]) => void, maxFiles = 200_000) {
    this.repo = repo;
    this.projector = projector;
    this.push = push;
    this.maxFiles = maxFiles;
  }

  isScanning(projectId: string): boolean {
    return this.running.has(projectId);
  }

  private interval: NodeJS.Timeout | null = null;

  start(intervalMs = 10 * 60 * 1000, firstDelayMs = 3000): void {
    this.stop();
    this.timer = setTimeout(() => void this.scanAll(), firstDelayMs);
    this.interval = setInterval(() => void this.scanAll(), intervalMs);
    this.timer.unref();
    this.interval.unref();
  }

  stop(): void {
    if (this.timer) clearTimeout(this.timer);
    if (this.interval) clearInterval(this.interval);
    this.timer = null;
    this.interval = null;
  }

  async scanAll(): Promise<void> {
    for (const p of this.repo.listProjects()) await this.scan(p);
  }

  /** Scans one project; resolves when done. A scan already in progress is joined, not started twice. */
  scan(project: Project): Promise<void> {
    const inFlight = this.running.get(project.id);
    if (inFlight) return inFlight;
    // Start on the next microtask, so the job is registered before it can finish (demo scans are synchronous).
    const job = Promise.resolve().then(() => this.runScan(project));
    this.running.set(project.id, job);
    return job;
  }

  private async runScan(project: Project): Promise<void> {
    const startedAt = Date.now();
    this.repo.startScan(project.id, startedAt, project.isDemo ? 'demo' : 'observed');
    this.pushSummary(project.id);
    let result = { files: 0, bytes: 0, truncated: false, error: null as string | null };
    try {
      const assets = project.isDemo
        ? demoInventory(project, startedAt)
        : (await scanProject(project.id, project.rootPath, { rules: this.projector.rulesFor(project.id), strict: this.projector.isFolderProject(project.id), maxFiles: this.maxFiles })).assets;
      if (!this.repo.getProject(project.id)) return; // removed while scanning
      this.repo.replaceAssets(project.id, assets);
      result = { files: assets.length, bytes: assets.reduce((s, a) => s + a.size, 0), truncated: assets.length >= this.maxFiles, error: null };
    } catch (err) {
      result.error = (err as Error).message.slice(0, 200);
    } finally {
      this.running.delete(project.id);
      if (this.repo.getProject(project.id)) {
        this.repo.finishScan(project.id, Date.now(), result);
        this.pushSummary(project.id);
      }
    }
  }

  /** Re-labels the stored inventory with the project's current rules (after a rule change). */
  reclassify(project: Project): void {
    const rules = this.projector.rulesFor(project.id);
    const changes: { path: string; departmentId: DepartmentId }[] = [];
    for (const a of this.repo.allAssets(project.id)) {
      const departmentId = classifyDepartment({ toolName: 'scan', target: a.path, projectRoot: null, strict: this.projector.isFolderProject(project.id) }, rules);
      if (departmentId !== a.departmentId) changes.push({ path: a.path, departmentId });
    }
    this.repo.updateAssetDepartments(project.id, changes);
    this.pushSummary(project.id);
  }

  private pushSummary(projectId: string): void {
    const summary = this.repo.inventorySummary(projectId, this.running.has(projectId));
    if (summary) this.push([{ entity: 'inventory', op: 'upsert', data: summary }]);
  }
}

/** Typical folders per department for the generated demo inventory. */
const DEMO_FILES: Record<DepartmentId, string[]> = {
  hq: ['Docs/GameDesign.md', 'Docs/Roadmap.md', 'Docs/Pitch.pdf', 'README.md'],
  environment: ['Assets/Scenes/Harbor.unity', 'Assets/Environment/Terrain/Coast.terrainlayer', 'Assets/Environment/Skybox/Dusk.mat', 'Assets/Environment/Rocks/Rock_A.fbx'],
  buildings: ['Assets/Buildings/Warehouse/Warehouse.fbx', 'Assets/Buildings/Tower/Tower.prefab', 'Assets/Buildings/Bridge/Bridge.fbx'],
  props: ['Assets/Props/Crate/Crate.fbx', 'Assets/Props/Barrel/Barrel.prefab', 'Assets/Props/Lamp/Lamp_Albedo.png'],
  characters: ['Assets/Characters/Hero/Hero.fbx', 'Assets/Characters/Hero/Hero_Albedo.png', 'Assets/Characters/NPCs/Merchant.prefab'],
  enemies: ['Assets/Enemies/Drone/Drone.fbx', 'Assets/Enemies/Drone/DroneAI.cs', 'Assets/Enemies/Boss/Kraken.fbx'],
  animations: ['Assets/Animations/Hero/Run.anim', 'Assets/Animations/Hero/Hero.controller', 'Assets/Animations/Drone/Hover.anim'],
  gameplay: ['Assets/Scripts/Core/GameLoop.cs', 'Assets/Scripts/Player/PlayerController.cs', 'Assets/Scripts/Inventory/Inventory.cs'],
  lore: ['Assets/Lore/Factions.md', 'Assets/Lore/Dialogue/Merchant.yaml', 'Assets/Lore/Quests/FirstLight.md'],
  vfx: ['Assets/VFX/RainSplash.vfx', 'Assets/VFX/Shaders/Water.shadergraph', 'Assets/VFX/Sparks.vfx'],
  ui: ['Assets/UI/Hud.uxml', 'Assets/UI/Hud.uss', 'Assets/UI/Icons/Coin.png'],
  qa: ['Assets/Tests/EditMode/MovementTests.cs', 'Assets/Tests/PlayMode/SaveLoadTests.cs'],
  warehouse: ['Assets/ThirdParty/Fonts/Inter.ttf', 'Assets/Imports/Kit/Kit.unitypackage', 'Assets/Audio/Ambience/Harbor.wav'],
};

/** Deterministic, clearly labelled demo inventory (a few hundred files per demo studio). */
export function demoInventory(project: Project, now: number): Asset[] {
  let seed = project.citySeed || 1;
  const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const out: Asset[] = [];
  for (const dept of DEPARTMENT_IDS) {
    const base = DEMO_FILES[dept];
    const copies = 6 + Math.floor(rand() * 30);
    for (let i = 0; i < copies; i++) {
      const template = base[i % base.length]!;
      const dot = template.lastIndexOf('.');
      const path = i < base.length ? template : `${template.slice(0, dot)}_${String(i).padStart(2, '0')}${template.slice(dot)}`;
      const ext = template.slice(dot + 1).toLowerCase();
      const kind = assetKind(ext);
      const size = Math.round((kind === 'mesh' ? 2e6 : kind === 'texture' ? 1.5e6 : kind === 'audio' ? 3e6 : 8e3) * (0.2 + rand() * 1.6));
      out.push({ projectId: project.id, path, kind, ext, size, mtime: now - Math.round(rand() * 14 * 864e5), departmentId: dept, provenance: 'demo' });
    }
  }
  return out;
}
