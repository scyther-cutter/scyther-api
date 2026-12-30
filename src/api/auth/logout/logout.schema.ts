import { errorResponseSchema } from '@/api/error-response.schema';
import { t } from 'elysia';

export const logoutSchema = {
  detail: {
    tags: ['Auth'],
    summary: 'Logout',
    description:
      'Apaga o cookie de sessão, com ou sem sessão válida. O token não é revogado e vale até expirar.',
  },
  response: {
    204: t.Void({ description: 'Cookie de sessão apagado' }),
    500: errorResponseSchema('Erro interno do servidor'),
  },
};
