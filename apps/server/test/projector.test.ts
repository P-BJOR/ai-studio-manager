import { describe, expect, it } from 'vitest';
import { ev, setup } from './helpers.ts';

describe('projector', () => {
  it('builds session, agent and activity from a tool cycle', () => {
    const { repo, projector } = setup();
    repo.insertProject({ id: 'p1', name: 'Neon', rootPath: 'C:\\Games\\Neon', citySeed: 1, createdAt: 0, isDemo: false });
    projector.reloadProjects();

    projector.apply(ev('SessionStart', { model: 'claude-opus-5-5' }), 'hook');
    projector.apply(ev('UserPromptSubmit', { promptLength: 12 }), 'hook');
    expect(repo.getAgent('sess-A')?.state).toBe('thinking');

    projector.apply(ev('PreToolUse', { toolName: 'Edit', toolUseId: 't1', target: 'C:\\Games\\Neon\\Assets\\UI\\Hud.uxml' }), 'hook');
    const working = repo.getAgent('sess-A')!;
    expect(working).toMatchObject({ state: 'working', currentTool: 'Edit', departmentId: 'ui', stateProvenance: 'observed' });

    projector.apply(ev('PostToolUse', { toolName: 'Edit', toolUseId: 't1', ok: true, durationMs: 5 }), 'hook');
    const acts = repo.activitiesOfAgent('sess-A', 10);
    expect(acts).toHaveLength(1);
    expect(acts[0]).toMatchObject({ toolName: 'Edit', ok: true, departmentId: 'ui', provenance: 'observed' });
    expect(acts[0]!.endedAt).not.toBeNull();

    projector.apply(ev('Stop'), 'hook');
    expect(repo.getAgent('sess-A')?.state).toBe('idle');
    expect(repo.getSession('sess-A')).toMatchObject({ projectId: 'p1', model: 'claude-opus-5-5', provenance: 'observed' });
  });

  it('opens and closes a permission blocker', () => {
    const { repo, projector } = setup();
    projector.apply(ev('PreToolUse', { toolName: 'Bash', toolUseId: 't1', commandHead: 'git' }), 'hook');
    projector.apply(ev('PermissionRequest', { toolName: 'Bash' }), 'hook');
    expect(repo.getAgent('sess-A')?.state).toBe('waiting_for_director');
    expect(repo.openBlockersOfAgent('sess-A')).toHaveLength(1);
    // the Notification duplicate does not open a second blocker
    projector.apply(ev('Notification', { notificationType: 'permission_prompt' }), 'hook');
    expect(repo.openBlockersOfAgent('sess-A')).toHaveLength(1);
    projector.apply(ev('PostToolUse', { toolName: 'Bash', toolUseId: 't1', ok: true }), 'hook');
    expect(repo.openBlockersOfAgent('sess-A')).toHaveLength(0);
  });

  it('tracks subagents as children of the main agent', () => {
    const { repo, projector } = setup();
    projector.apply(ev('SessionStart'), 'hook');
    projector.apply(ev('SubagentStart', { agentId: 'sub-1', agentType: 'Explore' }), 'hook');
    projector.apply(ev('PreToolUse', { agentId: 'sub-1', agentType: 'Explore', toolName: 'Read', toolUseId: 'x', target: 'C:\\Games\\Neon\\a.cs' }), 'hook');
    const sub = repo.getAgent('sub-1')!;
    expect(sub).toMatchObject({ parentAgentId: 'sess-A', isMain: false, state: 'working', agentType: 'Explore' });
    expect(repo.getAgent('sess-A')?.state).toBe('idle');
    projector.apply(ev('SubagentStop', { agentId: 'sub-1', agentType: 'Explore' }), 'hook');
    expect(repo.getAgent('sub-1')?.state).toBe('offline');
  });

  it('ignores out-of-order events for state but keeps the activity', () => {
    const { repo, projector } = setup();
    const pre = ev('PreToolUse', { toolName: 'Read', toolUseId: 't9' });
    const post = ev('PostToolUse', { toolName: 'Read', toolUseId: 't9', ok: true });
    projector.apply(post, 'hook');
    projector.apply(pre, 'hook');
    expect(repo.getAgent('sess-A')?.state).toBe('thinking');
    const acts = repo.activitiesOfAgent('sess-A', 10);
    expect(acts).toHaveLength(1);
    expect(acts[0]).toMatchObject({ ok: true, startedAt: pre.emittedAt });
  });

  it('opens a failure-streak blocker after 3 failures and clears it on success', () => {
    const { repo, projector } = setup();
    for (let i = 0; i < 3; i++) projector.apply(ev('PostToolUseFailure', { toolName: 'Bash', toolUseId: `f${i}`, ok: false }), 'hook');
    expect(repo.openBlocker('sess-A', 'tool_failure_streak')).toBeDefined();
    projector.apply(ev('PostToolUse', { toolName: 'Bash', toolUseId: 'ok', ok: true }), 'hook');
    expect(repo.openBlocker('sess-A', 'tool_failure_streak')).toBeUndefined();
  });

  it('ignores duplicate event ids (spool replay)', () => {
    const { repo, projector } = setup();
    const e = ev('PreToolUse', { toolName: 'Read', toolUseId: 'd1' });
    expect(projector.apply(e, 'hook').length).toBeGreaterThan(0);
    expect(projector.apply(e, 'hook')).toEqual([]);
    expect(repo.eventCount()).toBe(1);
    expect(repo.activitiesOfAgent('sess-A', 10)).toHaveLength(1);
  });

  it('ends the session and closes blockers on SessionEnd', () => {
    const { repo, projector } = setup();
    projector.apply(ev('PermissionRequest', { toolName: 'Write' }), 'hook');
    projector.apply(ev('SessionEnd', { reason: 'prompt_input_exit' }), 'hook');
    expect(repo.getSession('sess-A')?.endedAt).not.toBeNull();
    expect(repo.getAgent('sess-A')?.state).toBe('offline');
    expect(repo.openBlockersOfSession('sess-A')).toHaveLength(0);
  });

  it('labels demo events as demo and keeps them out of real projects (A9)', () => {
    const { repo, projector } = setup();
    repo.insertProject({ id: 'p1', name: 'Neon', rootPath: 'C:\\Games\\Neon', citySeed: 1, createdAt: 0, isDemo: false });
    projector.reloadProjects();
    projector.apply(ev('PreToolUse', { sessionId: 'demo-1', toolName: 'Edit', toolUseId: 'q', cwd: 'C:\\Games\\Neon' }), 'demo');
    expect(repo.getSession('demo-1')).toMatchObject({ provenance: 'demo', projectId: null });
    expect(repo.getAgent('demo-1')?.provenance).toBe('demo');
    expect(repo.activitiesOfAgent('demo-1', 1)[0]?.provenance).toBe('demo');
  });

  it('does not create agents from a bare SubagentStop (Desktop background helpers)', () => {
    const { repo, projector } = setup();
    projector.apply(ev('SessionStart'), 'hook');
    projector.apply(ev('SubagentStop', { agentId: 'helper-1' }), 'hook');
    expect(repo.getAgent('helper-1')).toBeUndefined();
    expect(repo.eventCount()).toBe(2);
  });

  it('records tasks', () => {
    const { repo, projector } = setup();
    projector.apply(ev('TaskCreated', { taskId: 'k1', taskSubject: 'Build HUD' }), 'hook');
    projector.apply(ev('TaskCompleted', { taskId: 'k1' }), 'hook');
    expect(repo.getTask('k1')).toMatchObject({ subject: 'Build HUD', status: 'completed' });
  });
});
