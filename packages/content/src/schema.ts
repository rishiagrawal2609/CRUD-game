import { z } from 'zod';

const checkSchema = z.discriminatedUnion('type', [
  z
    .object({
      type: z.literal('result'),
      compare: z.enum(['exact', 'firstBatch']).default('exact'),
      outputIndex: z.number().int().nonnegative().optional(),
    })
    .strict(),
  z
    .object({
      type: z.literal('methodUsed'),
      method: z.string().min(1),
      expected: z.boolean().default(true),
    })
    .strict(),
  z.object({ type: z.literal('returnValue'), fields: z.record(z.unknown()) }).strict(),
  z
    .object({ type: z.literal('collectionState'), collections: z.array(z.string().min(1)).min(1) })
    .strict(),
  z.object({ type: z.literal('error'), code: z.string().min(1) }).strict(),
  z.object({ type: z.literal('maxStatements'), max: z.number().int().positive() }).strict(),
]);

export const challengeSchema = z
  .object({
    id: z.string().regex(/^L[0-7](B|S|W)?-\d{2}$/),
    level: z.number().int().min(0).max(7),
    track: z.enum(['beginner', 'sql', 'workshop']).optional(),
    order: z.number().int().nonnegative(),
    title: z.string().min(1),
    objective: z.string().min(1),
    story: z.string(),
    task: z.string().min(1),
    sqlEquivalent: z.string().optional(),
    mode: z.enum(['read', 'write']),
    collections: z.record(z.string().regex(/^[A-Za-z][A-Za-z0-9_]*$/)),
    allowedMethods: z.array(z.string().min(1)).min(1),
    starter: z.string().default(''),
    providedData: z.array(z.record(z.unknown())).optional(),
    reference: z.string().min(1),
    alternatives: z.array(z.string()).default([]),
    checks: z.array(checkSchema).min(1),
    identityFields: z.array(z.string()).default(['_id']),
    par: z
      .object({
        attempts: z.number().int().positive(),
        maxStatements: z.number().int().positive().optional(),
      })
      .strict(),
    hints: z.tuple([z.string(), z.string(), z.string()]),
    mistakes: z.array(z.object({ message: z.string().min(1) }).strict()).default([]),
    concept: z
      .object({ title: z.string().min(1), body: z.string().min(1), docsUrl: z.string().url() })
      .strict(),
    outcome: z.string().min(1),
    commonErrors: z.array(z.string()).default([]),
    datt: z.array(z.string()).default([]),
    boss: z.boolean().default(false),
    bonus: z.boolean().default(false),
  })
  .strict();

export type Challenge = z.infer<typeof challengeSchema>;
export type ChallengeCheck = z.infer<typeof checkSchema>;
