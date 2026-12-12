import { z } from 'zod';

export const registerRequestSchema = z.object({
  body: z.object({
    name: z.string(),
    email: z.string(),
    password: z.string(),
  }),
});

export type RegisterRequestType = z.infer<typeof registerRequestSchema>;
