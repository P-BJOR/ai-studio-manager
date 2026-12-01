import { DatabaseSync } from 'node:sqlite';

const MIGRATIONS: string[] = [
  /* 1 */ `
  CREATE TABLE events (
    event_id    TEXT PRIMARY KEY,
    received_at INTEGER NOT NULL,
    emitted_at  INTEGER NOT NULL,
    seq         INTEGER NOT NULL,
    session_id  TEXT NOT NULL,
    agent_id    TEXT,
    hook        TEXT NOT NULL,
    tool_name   TEXT,
    source      TEXT NOT NULL,
    payload     TEXT NOT NULL
  );
  CREATE INDEX events_received ON events(received_at);
  CREATE INDEX events_session ON events(session_id);

  CREATE TABLE projects (
    id         TEXT PRIMARY KEY,
    name       TEXT NOT NULL,
    root_path  TEXT NOT NULL UNIQUE,
    city_seed  INTEGER NOT NULL,
    created_at INTEGER NOT NULL,
    is_demo    INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE sessions (
    session_id      TEXT PRIMARY KEY,
    project_id      TEXT,
    cwd             TEXT,
    entrypoint      TEXT,
    model           TEXT,
    name            TEXT,
    permission_mode TEXT,
    registry_status TEXT,
    started_at      INTEGER NOT NULL,
    last_event_at   INTEGER NOT NULL,
    ended_at        INTEGER,
    provenance      TEXT NOT NULL,
    has_hooks       INTEGER NOT NULL DEFAULT 0
  );

  CREATE TABLE agents (
    agent_id         TEXT PRIMARY KEY,
    session_id       TEXT NOT NULL,
    parent_agent_id  TEXT,
    agent_type       TEXT,
    is_main          INTEGER NOT NULL,
    state            TEXT NOT NULL,
    state_provenance TEXT NOT NULL,
    state_at         INTEGER NOT NULL,
    department_id    TEXT,
    current_tool     TEXT,
    current_target   TEXT,
    last_event_at    INTEGER NOT NULL,
    started_at       INTEGER NOT NULL,
    ended_at         INTEGER,
    provenance       TEXT NOT NULL,
    failure_streak   INTEGER NOT NULL DEFAULT 0
  );
  CREATE INDEX agents_session ON agents(session_id);

  CREATE TABLE activities (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    agent_id      TEXT NOT NULL,
    session_id    TEXT NOT NULL,
    tool_name     TEXT NOT NULL,
    tool_use_id   TEXT,
    target        TEXT,
    command_head  TEXT,
    department_id TEXT NOT NULL,
    started_at    INTEGER NOT NULL,
    ended_at      INTEGER,
    ok            INTEGER,
    provenance    TEXT NOT NULL
  );
  CREATE INDEX activities_tool_use ON activities(tool_use_id);
  CREATE INDEX activities_agent ON activities(agent_id, started_at);

  CREATE TABLE blockers (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    agent_id   TEXT NOT NULL,
    session_id TEXT NOT NULL,
    kind       TEXT NOT NULL,
    detail     TEXT,
    opened_at  INTEGER NOT NULL,
    closed_at  INTEGER,
    provenance TEXT NOT NULL
  );
  CREATE INDEX blockers_open ON blockers(agent_id, closed_at);

  CREATE TABLE tasks (
    id           TEXT PRIMARY KEY,
    session_id   TEXT NOT NULL,
    subject      TEXT,
    status       TEXT NOT NULL,
    created_at   INTEGER NOT NULL,
    completed_at INTEGER,
    provenance   TEXT NOT NULL
  );
  `,
  /* 2: V0.4 project inventory, department rules, Director notes (ADR-031) */ `
  CREATE TABLE assets (
    project_id    TEXT NOT NULL,
    path          TEXT NOT NULL,
    kind          TEXT NOT NULL,
    ext           TEXT NOT NULL,
    size          INTEGER NOT NULL,
    mtime         INTEGER NOT NULL,
    department_id TEXT NOT NULL,
    provenance    TEXT NOT NULL,
    PRIMARY KEY (project_id, path)
  );
  CREATE INDEX assets_department ON assets(project_id, department_id);
  CREATE INDEX assets_mtime ON assets(project_id, mtime);

  CREATE TABLE scans (
    project_id  TEXT PRIMARY KEY,
    started_at  INTEGER NOT NULL,
    finished_at INTEGER,
    files       INTEGER NOT NULL DEFAULT 0,
    bytes       INTEGER NOT NULL DEFAULT 0,
    truncated   INTEGER NOT NULL DEFAULT 0,
    error       TEXT,
    provenance  TEXT NOT NULL
  );

  CREATE TABLE department_rules (
    id            TEXT PRIMARY KEY,
    project_id    TEXT NOT NULL,
    priority      INTEGER NOT NULL,
    pattern       TEXT NOT NULL,
    department_id TEXT NOT NULL,
    created_at    INTEGER NOT NULL
  );
  CREATE INDEX rules_project ON department_rules(project_id, priority);

  CREATE TABLE notes (
    id            TEXT PRIMARY KEY,
    project_id    TEXT,
    department_id TEXT,
    text          TEXT NOT NULL,
    status        TEXT NOT NULL,
    created_at    INTEGER NOT NULL,
    updated_at    INTEGER NOT NULL
  );
  `,
  /* 3: V0.5 command center: delegated sessions, their progress, audit log (ADR-033) */ `
  CREATE TABLE delegations (
    id            TEXT PRIMARY KEY,
    project_id    TEXT NOT NULL,
    department_id TEXT,
    order_text    TEXT NOT NULL,
    mode          TEXT NOT NULL,
    status        TEXT NOT NULL,
    session_id    TEXT,
    created_at    INTEGER NOT NULL,
    started_at    INTEGER,
    ended_at      INTEGER,
    exit_code     INTEGER,
    result_text   TEXT,
    turns         INTEGER,
    error         TEXT
  );
  CREATE INDEX delegations_created ON delegations(created_at);

  CREATE TABLE delegation_events (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    delegation_id TEXT NOT NULL,
    seq           INTEGER NOT NULL,
    at            INTEGER NOT NULL,
    kind          TEXT NOT NULL,
    text          TEXT NOT NULL,
    tool          TEXT
  );
  CREATE INDEX delegation_events_delegation ON delegation_events(delegation_id, seq);

  CREATE TABLE audit_log (
    id            INTEGER PRIMARY KEY AUTOINCREMENT,
    at            INTEGER NOT NULL,
    action        TEXT NOT NULL,
    project_id    TEXT,
    delegation_id TEXT,
    detail        TEXT NOT NULL
  );
  `,
  /* 4: room layout per project (ADR-038); null = the classic twelve game rooms */ `
  ALTER TABLE projects ADD COLUMN layout_json TEXT;
  `,
  /* 5: showcase choices per project (ADR-039) */ `
  CREATE TABLE showcase_prefs (
    project_id TEXT PRIMARY KEY,
    json       TEXT NOT NULL
  );
  `,
];

export function openDatabase(path: string): DatabaseSync {
  const db = new DatabaseSync(path);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 2000;');
  migrate(db);
  return db;
}

function migrate(db: DatabaseSync): void {
  const row = db.prepare('PRAGMA user_version').get() as { user_version: number } | undefined;
  let version = row?.user_version ?? 0;
  while (version < MIGRATIONS.length) {
    db.exec('BEGIN');
    try {
      db.exec(MIGRATIONS[version]!);
      version += 1;
      db.exec(`PRAGMA user_version = ${version}`);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }
}
