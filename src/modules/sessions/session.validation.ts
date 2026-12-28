import { z } from 'zod';

export const sessionIdParamsSchema = z
  .object({
    sessionId: z.uuid('Session ID must be a valid UUID'),
  })
  .strict();

export type SessionIdParams = z.infer<typeof sessionIdParamsSchema>;
