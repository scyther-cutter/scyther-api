import { errorResponseSchema } from '@/api/error-response.schema';
import { sessionSecurity } from '@/api/session-security';
import { t } from 'elysia';

export const videoFileSchema = (summary: string, description: string) => ({
  detail: {
    tags: ['Videos'],
    summary,
    description,
    security: sessionSecurity,
  },
  params: t.Object({ id: t.String({ format: 'uuid' }) }),
  response: {
    302: t.Literal('', {
      description: 'URL pré-assinada no header Location, válida por 5 minutos',
    }),
    401: errorResponseSchema(
      'Token ausente, inválido ou expirado (UNAUTHORIZED)',
    ),
    404: errorResponseSchema(
      'Vídeo inexistente ou de outra pessoa (VIDEO_NOT_FOUND)',
    ),
    409: errorResponseSchema('O vídeo não está em COMPLETED (NOT_READY)'),
    410: errorResponseSchema('O vídeo expirou (EXPIRED)'),
    422: errorResponseSchema('Dados inválidos (VALIDATION_ERROR)'),
    500: errorResponseSchema('Erro interno do servidor'),
  },
});
