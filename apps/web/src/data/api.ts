import type { Activity, Agent, AssetKind, AssetPage, AuditEntry, Blocker, Delegation, DelegationEvent, DelegationMode, DepartmentId, DepartmentRule, Note, Project, RoomLayout, Session, Showcase, ShowcasePrefs } from '@asm/shared';

export interface RuleExplanation {
  departmentId: DepartmentId;
  source: 'project' | 'default' | 'fallback';
  ruleId: string | null;
  pattern: string | null;
}

export interface AssetFilter {
  department?: DepartmentId | null;
  kind?: AssetKind | null;
  q?: string;
  limit?: number;
  offset?: number;
}

const enc = encodeURIComponent;

/** URL of the read-only preview of an inventoried file. */
export function fileUrl(projectId: string, path: string): string {
  return `/api/projects/${enc(projectId)}/file?path=${enc(path)}`;
}

async function request<T>(method: string, url: string, body?: unknown): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: body ? { 'content-type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    let message = `${res.status} ${res.statusText}`;
    try {
      const j = (await res.json()) as { error?: string };
      if (j.error) message = j.error;
    } catch {
      // no JSON body
    }
    throw new Error(message);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export const api = {
  registerProject: (rootPath: string, name?: string) => request<Project>('POST', '/api/projects', { rootPath, name }),
  removeProject: (id: string) => request<void>('DELETE', `/api/projects/${encodeURIComponent(id)}`),
  agentDetail: (id: string) =>
    request<{ agent: Agent; session: Session | null; activities: Activity[]; blockers: Blocker[] }>('GET', `/api/agents/${encodeURIComponent(id)}`),
  demoStart: (scale: 'small' | 'large' = 'small') => request<void>('POST', '/api/demo/start', { scale }),
  demoStop: () => request<void>('POST', '/api/demo/stop'),
  demoClear: () => request<void>('DELETE', '/api/demo'),
  // V0.4
  scanProject: (id: string) => request<void>('POST', `/api/projects/${enc(id)}/scan`),
  assets: (id: string, f: AssetFilter) => {
    const q = new URLSearchParams();
    if (f.department) q.set('department', f.department);
    if (f.kind) q.set('kind', f.kind);
    if (f.q) q.set('q', f.q);
    q.set('limit', String(f.limit ?? 40));
    q.set('offset', String(f.offset ?? 0));
    return request<AssetPage>('GET', `/api/projects/${enc(id)}/assets?${q}`);
  },
  // ADR-038: rooms from folders
  projectFolders: (id: string) => request<string[]>('GET', `/api/projects/${enc(id)}/folders`),
  saveLayout: (id: string, layout: RoomLayout) => request<RoomLayout>('PUT', `/api/projects/${enc(id)}/layout`, layout),
  autoLayout: (id: string) => request<RoomLayout>('POST', `/api/projects/${enc(id)}/layout/auto`),
  // ADR-039: courtyard showcase
  showcase: (id: string) => request<Showcase>('GET', `/api/projects/${enc(id)}/showcase`),
  saveShowcase: (id: string, prefs: ShowcasePrefs) => request<Showcase>('PUT', `/api/projects/${enc(id)}/showcase`, prefs),
  removeShowcaseFile: (id: string) => request<Showcase>('DELETE', `/api/projects/${enc(id)}/showcase/custom`),
  uploadShowcaseFile: async (id: string, file: File): Promise<Showcase> => {
    const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
    const res = await fetch(`/api/projects/${enc(id)}/showcase/custom?ext=${enc(ext)}`, { method: 'POST', headers: { 'content-type': 'application/octet-stream' }, body: file });
    if (!res.ok) throw new Error(((await res.json().catch(() => ({}))) as { error?: string }).error ?? `${res.status} ${res.statusText}`);
    return (await res.json()) as Showcase;
  },
  defaultRules: () => request<{ department: DepartmentId; globs: string[] }[]>('GET', '/api/rules/defaults'),
  saveRules: (id: string, rules: { pattern: string; departmentId: DepartmentId }[]) => request<DepartmentRule[]>('PUT', `/api/projects/${enc(id)}/rules`, { rules }),
  testRule: (id: string, path: string, rules?: { pattern: string; departmentId: DepartmentId }[]) =>
    request<RuleExplanation>('POST', `/api/projects/${enc(id)}/rules/test`, { path, rules }),
  createNote: (text: string, projectId: string | null, departmentId: DepartmentId | null) => request<Note>('POST', '/api/notes', { text, projectId, departmentId }),
  updateNote: (id: string, patch: { text?: string; status?: 'open' | 'done'; departmentId?: DepartmentId | null }) => request<Note>('PATCH', `/api/notes/${enc(id)}`, patch),
  deleteNote: (id: string) => request<void>('DELETE', `/api/notes/${enc(id)}`),
  // V0.5 command center. `confirm: true` is sent only from the confirmation dialog.
  startDelegation: (o: { projectId: string; departmentId: DepartmentId | null; order: string; mode: DelegationMode }) =>
    request<Delegation>('POST', '/api/delegations', { ...o, confirm: true }),
  delegationDetail: (id: string) => request<{ delegation: Delegation; events: DelegationEvent[] }>('GET', `/api/delegations/${enc(id)}`),
  stopDelegation: (id: string) => request<void>('POST', `/api/delegations/${enc(id)}/stop`),
  deleteDelegation: (id: string) => request<void>('DELETE', `/api/delegations/${enc(id)}`),
  audit: () => request<AuditEntry[]>('GET', '/api/audit?limit=100'),
};
