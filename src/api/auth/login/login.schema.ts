import { errorResponseSchema } from '@/api/error-response.schema';
import { t } from 'elysia';

export const loginSchema = {
  detail: {
    tags: ['Auth'],
    summary: 'Login',
    description:
      'Autentica um usuário e retorna um token JWT válido por 1 hora. O token também vai no cookie scyther_session, que os scripts da página não leem.',
  },
  body: t.Object({
    email: t.String({ examples: ['ada@example.com'] }),
    password: t.String({ examples: ['correct horse'] }),
  }),
  response: {
    200: t.Object(
      {
        token: t.String({ examples: ['eyJhbGciOiJIUzI1NiJ9...'] }),
        expiresAt: t.String({ examples: ['2026-12-12T13:00:00.000Z'] }),
      },
      { description: 'Login realizado com sucesso' },
    ),
    401: errorResponseSchema('Credenciais inválidas (INVALID_CREDENTIALS)'),
    422: errorResponseSchema('Dados inválidos (VALIDATION_ERROR)'),
    429: errorResponseSchema(
      'Tentativas demais (TOO_MANY_ATTEMPTS). O header Retry-After diz quantos segundos esperar.',
    ),
    500: errorResponseSchema('Erro interno do servidor'),
  },
};
