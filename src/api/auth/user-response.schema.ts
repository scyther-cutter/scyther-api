import { t } from 'elysia';

export const userResponseSchema = (description: string) =>
  t.Object(
    {
      id: t.String({ examples: ['0193f2a1-7c3e-7b52-9d1a-5e4f3c2b1a00'] }),
      name: t.String({ examples: ['Ada Lovelace'] }),
      email: t.String({ examples: ['ada@example.com'] }),
      createdAt: t.String({ examples: ['2026-12-12T12:00:00.000Z'] }),
    },
    { description },
  );
