import { t } from 'elysia';

export const errorResponseSchema = (description: string) =>
  t.Object(
    {
      error: t.Object({
        code: t.String({ examples: ['VALIDATION_ERROR'] }),
        message: t.String({ examples: ['Os dados enviados são inválidos.'] }),
      }),
    },
    { description },
  );
