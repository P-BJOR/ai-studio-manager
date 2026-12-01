export const DEPARTMENT_IDS = [
  'hq',
  'environment',
  'buildings',
  'props',
  'characters',
  'enemies',
  'animations',
  'gameplay',
  'lore',
  'vfx',
  'ui',
  'qa',
  'warehouse',
] as const;

export type DepartmentId = (typeof DEPARTMENT_IDS)[number];

export interface DepartmentInfo {
  id: DepartmentId;
  name: string;
  short: string;
  description: string;
}

export const DEPARTMENTS: readonly DepartmentInfo[] = [
  { id: 'hq', name: 'Studio Headquarters', short: 'HQ', description: 'Planning, direction, documentation and unclassified work.' },
  { id: 'environment', name: 'Environment', short: 'ENV', description: 'Terrain, levels, scenes, lighting and skyboxes.' },
  { id: 'buildings', name: 'Buildings', short: 'BLD', description: 'Architecture and structural assets.' },
  { id: 'props', name: 'Props', short: 'PRP', description: 'Small and medium world objects.' },
  { id: 'characters', name: 'Characters', short: 'CHR', description: 'Player and NPC characters.' },
  { id: 'enemies', name: 'Enemies', short: 'ENM', description: 'Enemies, bosses and their AI.' },
  { id: 'animations', name: 'Animations', short: 'ANM', description: 'Rigs, clips and animation controllers.' },
  { id: 'gameplay', name: 'Gameplay Programming', short: 'GPL', description: 'Game code, systems and tooling.' },
  { id: 'lore', name: 'World and Lore', short: 'LOR', description: 'Story, worldbuilding, dialogue and narrative docs.' },
  { id: 'vfx', name: 'VFX', short: 'VFX', description: 'Particles, shaders and visual effects.' },
  { id: 'ui', name: 'UI', short: 'UI', description: 'Menus, HUD and interface.' },
  { id: 'qa', name: 'Quality Assurance', short: 'QA', description: 'Tests, builds, profiling and bug fixing.' },
  { id: 'warehouse', name: 'Asset Warehouse', short: 'WHS', description: 'Raw assets, imports, packages and storage.' },
];

export function departmentById(id: string): DepartmentInfo | undefined {
  return DEPARTMENTS.find((d) => d.id === id);
}
