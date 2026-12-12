import { errorResponseSchema } from '@/api/error-response.schema';
import { userResponseSchema } from '../user-response.schema';

export const meSchema = {
  detail: {
    tags: ['Auth'],
    summary: 'Me',
    description: 'Retorna os dados de quem está autenticado.',
    security: [{ bearerAuth: [] }],
  },
  response: {
    200: userResponseSchema('Dados do usuário'),
    401: errorResponseSchema(
      'Token ausente, inválido ou expirado (UNAUTHORIZED)',
    ),
    500: errorResponseSchema('Erro interno do servidor'),
  },
};
