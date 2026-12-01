import { lazy, Suspense } from 'react';
import { useStore } from './data/store.ts';
import { AgentDetail } from './panels/AgentDetail.tsx';
import { AgentTable } from './panels/AgentTable.tsx';
import { BlockerPanel } from './panels/BlockerPanel.tsx';
import { CityList } from './panels/CityList.tsx';
import { DepartmentDetail } from './panels/DepartmentDetail.tsx';
import { DepartmentGrid } from './panels/DepartmentGrid.tsx';
import { EventFeed } from './panels/EventFeed.tsx';
import { RulesEditor } from './panels/RulesEditor.tsx';
import { TaskBoard } from './panels/TaskBoard.tsx';
import { CommandCenter } from './panels/CommandCenter.tsx';
import { SettingsPanel } from './panels/SettingsPanel.tsx';
import { Tutorial } from './panels/Tutorial.tsx';
import { TopBar } from './panels/TopBar.tsx';

// three.js and React Three Fiber load only when the 3D city is opened.
const WorldView = lazy(() => import('./world/WorldView.tsx'));

export function App() {
  const loaded = useStore((s) => s.loaded);
  const connection = useStore((s) => s.connection);
  const view = useStore((s) => s.view);
  const hasDetail = useStore((s) => s.selectedAgentId !== null || s.selectedDepartment !== null || s.rulesProjectId !== null || s.settingsOpen);

  return (
    <div className={`app view-${view} ${hasDetail ? 'with-detail' : ''}`}>
      <TopBar />
      {!loaded ? (
        <main className="loading">
          {connection === 'closed' ? (
            <p>
              Cannot reach the local server on 127.0.0.1:47821. Restart AI Studio Manager, or run <code>npm run dev</code> in a source checkout.
            </p>
          ) : (
            <p>Connecting to the local server…</p>
          )}
        </main>
      ) : (
        <main className="layout">
          <CityList />
          <div className="center">
            {view === 'city' ? (
              <Suspense fallback={<div className="world-fallback panel">Loading the 3D city…</div>}>
                <WorldView />
              </Suspense>
            ) : view === 'board' ? (
              <TaskBoard />
            ) : view === 'command' ? (
              <CommandCenter />
            ) : (
              <DepartmentGrid />
            )}
            {view !== 'board' && view !== 'command' && <AgentTable />}
          </div>
          <div className="right">
            <BlockerPanel />
            <EventFeed />
          </div>
          <AgentDetail />
          <DepartmentDetail />
          <RulesEditor />
          <SettingsPanel />
        </main>
      )}
      <Tutorial />
      <footer className="legend">
        <span className="badge prov prov-observed">OBS</span> observed hook event
        <span className="badge prov prov-inferred">INF</span> inferred (heuristic or registry)
        <span className="badge prov prov-demo">DEMO</span> demo data · All data stays on this computer.
      </footer>
    </div>
  );
}
