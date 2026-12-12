import { z } from 'zod';

export const loginRequestSchema = z.object({
  body: z.object({
    email: z.string(),
    password: z.string(),
  }),
});

export type LoginRequestType = z.infer<typeof loginRequestSchema>;
