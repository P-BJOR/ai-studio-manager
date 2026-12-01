/** Hook events the monitor plugin subscribes to. Keep in sync with packages/monitor-plugin/hooks/hooks.json. */
export const MONITORED_HOOKS = [
  'SessionStart',
  'SessionEnd',
  'UserPromptSubmit',
  'PreToolUse',
  'PostToolUse',
  'PostToolUseFailure',
  'PermissionRequest',
  'PermissionDenied',
  'Notification',
  'SubagentStart',
  'SubagentStop',
  'Stop',
  'StopFailure',
  'TaskCreated',
  'TaskCompleted',
  'PreCompact',
  'PostCompact',
  'CwdChanged',
] as const;

export type MonitoredHook = (typeof MONITORED_HOOKS)[number];

export const EVENT_SOURCES = ['hook', 'registry', 'demo', 'system'] as const;
export type EventSource = (typeof EVENT_SOURCES)[number];
