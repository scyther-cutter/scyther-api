import { errorResponseSchema } from '@/api/error-response.schema';
import { sessionSecurity } from '@/api/session-security';
import { t } from 'elysia';

export const streamVideoEventsSchema = {
  detail: {
    tags: ['Videos'],
    summary: 'Stream video events',
    description:
      'Acompanha ao vivo os vídeos de quem está autenticado, por Server-Sent Events. O evento ready avisa que as mudanças passam a chegar: consulte GET /videos a cada ready. O evento status traz o vídeo, como em GET /videos; o evento progress traz videoId, percent e updatedAt. Depois do ready vem o último progresso dos vídeos em QUEUED ou PROCESSING. O EventSource do navegador não envia o header Authorization, mas envia o cookie de sessão.',
    security: sessionSecurity,
  },
  response: {
    200: t.Any({ description: 'Eventos em text/event-stream' }),
    401: errorResponseSchema(
      'Token ausente, inválido ou expirado (UNAUTHORIZED)',
    ),
    500: errorResponseSchema('Erro interno do servidor'),
  },
};
