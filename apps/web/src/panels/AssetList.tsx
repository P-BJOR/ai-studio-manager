import { useEffect, useState } from 'react';
import { ASSET_KINDS, type Asset, type AssetKind, type DepartmentId } from '@asm/shared';
import { api } from '../data/api.ts';
import { useStore } from '../data/store.ts';
import { AssetThumb, formatBytes } from '../ui/AssetThumb.tsx';
import { ProvenanceBadge } from '../ui/Badges.tsx';
import { relTime, useNow } from '../ui/format.ts';
import { layoutOf, roomInfo, roomsOf } from '../ui/rooms.ts';

const PAGE = 40;

/**
 * Inventory of one project (V0.4): a department's files, or every file when `department` is null
 * (the Asset Review room). Read from the app database; previews come from the project read-only.
 */
export function AssetList({ projectId, department }: { projectId: string; department: DepartmentId | null }) {
  const summary = useStore((s) => s.inventories[projectId]);
  const rulesVersion = useStore((s) => Object.values(s.rules).filter((r) => r.projectId === projectId).map((r) => r.id).join());
  const now = useNow(10_000);
  const [kind, setKind] = useState<AssetKind | ''>('');
  const [dept, setDept] = useState<DepartmentId | ''>('');
  const [q, setQ] = useState('');
  const [query, setQuery] = useState('');
  const [assets, setAssets] = useState<Asset[]>([]);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const effectiveDept = department ?? (dept || null);

  // Debounce the search box.
  useEffect(() => {
    const t = setTimeout(() => setQuery(q.trim()), 250);
    return () => clearTimeout(t);
  }, [q]);

  useEffect(() => {
    let alive = true;
    setError(null);
    api
      .assets(projectId, { department: effectiveDept, kind: kind || null, q: query, limit: PAGE, offset: 0 })
      .then((page) => {
        if (!alive) return;
        setAssets(page.assets);
        setTotal(page.total);
      })
      .catch((e: Error) => alive && setError(e.message));
    return () => {
      alive = false;
    };
  }, [projectId, effectiveDept, kind, query, summary?.scannedAt, summary?.files, rulesVersion]);

  const more = async () => {
    try {
      const page = await api.assets(projectId, { department: effectiveDept, kind: kind || null, q: query, limit: PAGE, offset: assets.length });
      setAssets((a) => [...a, ...page.assets]);
      setTotal(page.total);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  if (!summary) {
    return (
      <p className="hint">
        Not scanned yet. <button className="link" onClick={() => void api.scanProject(projectId)}>Scan now</button>
      </p>
    );
  }
  const count = department ? summary.byDepartment[department] : { files: summary.files, bytes: summary.bytes };

  return (
    <div className="asset-list">
      <p className="inventory-line">
        <b>{(count?.files ?? 0).toLocaleString()}</b> files · {formatBytes(count?.bytes ?? 0)}
        <span className="hint">
          {' '}
          · {summary.scanning ? 'scanning…' : `scanned ${relTime(summary.scannedAt, now)}`}
        </span>{' '}
        <ProvenanceBadge value={summary.provenance} />
        {!summary.scanning && summary.provenance !== 'demo' && (
          <button className="link" onClick={() => void api.scanProject(projectId)} title="Read the project folder again (read-only)">
            Rescan
          </button>
        )}
      </p>
      {summary.truncated && <p className="hint warn-text">Stopped at the file limit; the inventory is incomplete.</p>}
      {summary.error && <p className="error-text">Scan failed: {summary.error}</p>}
      <p className="hint">
        Files and sizes are read from disk (observed); the department comes from path rules <ProvenanceBadge value="inferred" />.
      </p>

      <div className="asset-filters">
        <input aria-label="Search files" placeholder="Search path…" value={q} onChange={(e) => setQ(e.target.value)} />
        <select aria-label="Kind" value={kind} onChange={(e) => setKind(e.target.value as AssetKind | '')}>
          <option value="">All kinds</option>
          {ASSET_KINDS.map((k) => (
            <option key={k} value={k}>
              {k} {summary.byKind[k] ? `(${summary.byKind[k]!.files})` : ''}
            </option>
          ))}
        </select>
        {!department && (
          <select aria-label="Department" value={dept} onChange={(e) => setDept(e.target.value as DepartmentId | '')}>
            <option value="">All departments</option>
            {roomsOf(layoutOf(useStore.getState().projects[projectId])).map((d) => (
              <option key={d.id} value={d.id}>
                {d.name} {summary.byDepartment[d.id] ? `(${summary.byDepartment[d.id]!.files})` : ''}
              </option>
            ))}
          </select>
        )}
      </div>

      {error && <p className="error-text">{error}</p>}
      {assets.length === 0 && !error ? (
        <p className="hint">No files match.</p>
      ) : (
        <ul className="assets">
          {assets.map((a) => {
            const slash = a.path.lastIndexOf('/');
            return (
              <li key={a.path} title={a.path}>
                <AssetThumb asset={a} />
                <span className="asset-name">
                  <span className="asset-file">{a.path.slice(slash + 1)}</span>
                  <span className="asset-dir">{slash > 0 ? a.path.slice(0, slash) : '/'}</span>
                </span>
                <span className="asset-meta">
                  {!department && <span className="dept-short">{roomInfo(layoutOf(useStore.getState().projects[projectId]), a.departmentId).short}</span>}
                  <span>{formatBytes(a.size)}</span>
                  <span className="hint">{relTime(a.mtime, now)}</span>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {assets.length < total && (
        <button className="ghost more" onClick={() => void more()}>
          Show more ({(total - assets.length).toLocaleString()} left)
        </button>
      )}
    </div>
  );
}
