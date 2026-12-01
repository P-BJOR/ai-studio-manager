import { z } from 'zod';

/**
 * Sanitized event as produced by packages/monitor-plugin/scripts/lib.mjs.
 * The schema is strict: unknown keys are rejected, so content fields that slip
 * past the emitter are refused server-side as well.
 */
const shortStr = (max: number) => z.string().max(max);

export const IngestEventSchema = z
  .object({
    v: z.literal(1),
    eventId: z.string().uuid(),
    emittedAt: z.number().int().positive(),
    seq: z.number().int().nonnegative(),
    pid: z.number().int().optional(),
    hook: shortStr(64),
    sessionId: shortStr(128),
    agentId: shortStr(128).optional(),
    agentType: shortStr(128).optional(),
    cwd: shortStr(1024).optional(),
    permissionMode: shortStr(32).optional(),
    model: shortStr(128).optional(),
    source: shortStr(32).optional(),
    reason: shortStr(64).optional(),
    sessionTitle: shortStr(160).optional(),
    toolName: shortStr(128).optional(),
    toolUseId: shortStr(128).optional(),
    mcpServer: shortStr(128).optional(),
    target: shortStr(1024).optional(),
    commandHead: shortStr(32).optional(),
    durationMs: z.number().nonnegative().optional(),
    ok: z.boolean().optional(),
    notificationType: shortStr(64).optional(),
    promptLength: z.number().int().nonnegative().optional(),
    taskId: shortStr(128).optional(),
    taskSubject: shortStr(160).optional(),
    errorKind: shortStr(64).optional(),
  })
  .strict();

export type IngestEvent = z.infer<typeof IngestEventSchema>;
