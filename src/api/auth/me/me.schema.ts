import { errorResponseSchema } from '@/api/error-response.schema';
import { sessionSecurity } from '@/api/session-security';
import { userResponseSchema } from '../user-response.schema';

export const meSchema = {
  detail: {
    tags: ['Auth'],
    summary: 'Me',
    description: 'Retorna os dados de quem está autenticado.',
    security: sessionSecurity,
  },
  response: {
    200: userResponseSchema('Dados do usuário'),
    401: errorResponseSchema(
      'Token ausente, inválido ou expirado (UNAUTHORIZED)',
    ),
    500: errorResponseSchema('Erro interno do servidor'),
  },
};
