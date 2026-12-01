import { z } from 'zod';
import { DEPARTMENT_IDS } from './departments.ts';
import { DELEGATION_MODES } from './delegation.ts';

/** Request bodies of the V0.4 write API (rules and notes live in the app database only). */
const Department = z.enum(DEPARTMENT_IDS);

/** A glob on project-relative paths: printable, no backslashes, no parent-directory segments. */
const Pattern = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((p) => !/[\\\0]/.test(p) && !p.split('/').includes('..'), 'use forward slashes and no ".." segments');

export const RuleInputSchema = z.object({ pattern: Pattern, departmentId: Department }).strict();
export const RulesReplaceSchema = z.object({ rules: z.array(RuleInputSchema).max(100) }).strict();
/** Test a path against unsaved rules (`rules`) or, when omitted, the saved ones. */
export const RuleTestSchema = z.object({ path: z.string().trim().min(1).max(1024), rules: z.array(RuleInputSchema).max(100).optional() }).strict();

export const NoteCreateSchema = z
  .object({
    text: z.string().trim().min(1).max(2000),
    projectId: z.string().max(128).nullable().default(null),
    departmentId: Department.nullable().default(null),
  })
  .strict();

export const NoteUpdateSchema = z
  .object({
    text: z.string().trim().min(1).max(2000).optional(),
    status: z.enum(['open', 'done']).optional(),
    departmentId: Department.nullable().optional(),
  })
  .strict();

export type RuleInput = z.infer<typeof RuleInputSchema>;
export type NoteCreate = z.infer<typeof NoteCreateSchema>;
export type NoteUpdate = z.infer<typeof NoteUpdateSchema>;

/**
 * Start a Claude Code session from the command center (V0.5, ADR-033). `confirm` must be true: it is
 * only sent from the app's confirmation dialog, the Director's per-action authorization.
 */
export const DelegationCreateSchema = z
  .object({
    projectId: z.string().min(1).max(128),
    departmentId: Department.nullable().default(null),
    order: z.string().trim().min(1).max(8000),
    mode: z.enum(DELEGATION_MODES).default('plan'),
    confirm: z.literal(true),
  })
  .strict();
export type DelegationCreate = z.infer<typeof DelegationCreateSchema>;

/**
 * Room layout of a studio (ADR-038). Folders are project-relative, forward slashes, no `..` segments;
 * the server also checks that each one is an existing folder inside the project.
 */
const FolderPath = z
  .string()
  .trim()
  .min(1)
  .max(400)
  .refine((p) => !/[\\0:*?"<>|]/.test(p) && !p.startsWith('/') && !p.split('/').some((s) => s === '..' || s === '' || s === '.'), 'a folder inside the project, with forward slashes');
const RoomEntrySchema = z.object({ id: Department.exclude(['hq']), label: z.string().trim().min(1).max(40), folder: FolderPath.nullable() }).strict();
export const RoomLayoutSchema = z
  .object({ west: z.array(RoomEntrySchema).max(6), east: z.array(RoomEntrySchema).max(6) })
  .strict()
  .refine((l) => new Set([...l.west, ...l.east].map((r) => r.id)).size === l.west.length + l.east.length, 'each room slot can be used once');

/** The Director's choice for a studio's showcase (V1.1, ADR-039). */
export const ShowcasePrefsSchema = z
  .object({
    statue: z.enum(['auto', 'none', 'asset', 'custom']),
    assetPath: z.string().max(1024).nullable(),
    decor: z.enum(['auto', 'none']),
  })
  .strict();
