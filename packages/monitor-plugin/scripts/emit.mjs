#!/usr/bin/env node
// AI Studio Manager monitor hook entry point.
// Contract (see docs/monitoring-research.md):
//   - always exits 0
//   - never writes to stdout or stderr
//   - never blocks: hard self-exit after 2 s

const killer = setTimeout(() => process.exit(0), 2000);
killer.unref();

process.on('uncaughtException', () => process.exit(0));
process.on('unhandledRejection', () => process.exit(0));

try {
  const { run } = await import('./lib.mjs');
  await run();
} catch {
  // swallow everything
}
process.exit(0);
