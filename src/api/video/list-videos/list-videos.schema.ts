import { errorResponseSchema } from '@/api/error-response.schema';
import { sessionSecurity } from '@/api/session-security';
import { t } from 'elysia';
import {
  videoResponseSchema,
  videoStatusSchema,
} from '../video-response.schema';

export const listVideosSchema = {
  detail: {
    tags: ['Videos'],
    summary: 'List videos',
    description:
      'Lista os vídeos de quem está autenticado, do mais recente ao mais antigo, 20 por página se limit não vier. Para a página seguinte, repita a chamada com o nextCursor em cursor e o mesmo status. Na última página, nextCursor é null.',
    security: sessionSecurity,
  },
  query: t.Object({
    limit: t.Optional(t.Integer({ minimum: 1, maximum: 100 })),
    cursor: t.Optional(t.String({ minLength: 1, maxLength: 200 })),
    status: t.Optional(videoStatusSchema),
  }),
  response: {
    200: t.Object(
      {
        items: t.Array(videoResponseSchema),
        nextCursor: t.Nullable(t.String()),
      },
      { description: 'Página de vídeos' },
    ),
    401: errorResponseSchema(
      'Token ausente, inválido ou expirado (UNAUTHORIZED)',
    ),
    422: errorResponseSchema('Dados inválidos (VALIDATION_ERROR)'),
    500: errorResponseSchema('Erro interno do servidor'),
  },
};
