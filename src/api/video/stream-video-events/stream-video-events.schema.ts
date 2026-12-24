import { errorResponseSchema } from '@/api/error-response.schema';
import { t } from 'elysia';

export const streamVideoEventsSchema = {
  detail: {
    tags: ['Videos'],
    summary: 'Stream video events',
    description:
      'Acompanha ao vivo os vídeos de quem está autenticado, por Server-Sent Events. O evento status traz o vídeo, como em GET /videos; o evento progress traz videoId, percent e updatedAt. A conexão começa com o último progresso dos vídeos em QUEUED ou PROCESSING. O EventSource do navegador não envia o header Authorization, então use fetch.',
    security: [{ bearerAuth: [] }],
  },
  response: {
    200: t.Any({ description: 'Eventos em text/event-stream' }),
    401: errorResponseSchema(
      'Token ausente, inválido ou expirado (UNAUTHORIZED)',
    ),
    500: errorResponseSchema('Erro interno do servidor'),
  },
};
