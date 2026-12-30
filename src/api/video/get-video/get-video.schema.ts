import { errorResponseSchema } from '@/api/error-response.schema';
import { sessionSecurity } from '@/api/session-security';
import { t } from 'elysia';
import { videoResponseSchema } from '../video-response.schema';

export const getVideoSchema = {
  detail: {
    tags: ['Videos'],
    summary: 'Get video',
    description:
      'Devolve o vídeo com o último progresso informado pelo worker. O campo progress não vem quando não há progresso guardado ou o Redis não responde.',
    security: sessionSecurity,
  },
  params: t.Object({ id: t.String({ format: 'uuid' }) }),
  response: {
    200: t.Object(
      {
        ...videoResponseSchema.properties,
        progress: t.Optional(
          t.Object({
            percent: t.Integer({ examples: [68] }),
            updatedAt: t.String({ examples: ['2026-12-12T12:01:00.000Z'] }),
          }),
        ),
      },
      { description: 'Vídeo e último progresso' },
    ),
    401: errorResponseSchema(
      'Token ausente, inválido ou expirado (UNAUTHORIZED)',
    ),
    404: errorResponseSchema(
      'Vídeo inexistente ou de outra pessoa (VIDEO_NOT_FOUND)',
    ),
    422: errorResponseSchema('Dados inválidos (VALIDATION_ERROR)'),
    500: errorResponseSchema('Erro interno do servidor'),
  },
};
