import { errorResponseSchema } from '@/api/error-response.schema';
import { t } from 'elysia';
import { userResponseSchema } from '../user-response.schema';

export const registerSchema = {
  detail: {
    tags: ['Auth'],
    summary: 'Register',
    description:
      'Cria a conta. O e-mail é guardado com trim e em minúsculas; a senha tem de 8 a 72 caracteres e o nome, de 1 a 100.',
  },
  body: t.Object({
    name: t.String({ examples: ['Ada Lovelace'] }),
    email: t.String({ examples: ['ada@example.com'] }),
    password: t.String({ examples: ['correct horse'] }),
  }),
  response: {
    201: userResponseSchema('Conta criada'),
    409: errorResponseSchema('E-mail já em uso (EMAIL_TAKEN)'),
    422: errorResponseSchema('Dados inválidos (VALIDATION_ERROR)'),
    500: errorResponseSchema('Erro interno do servidor'),
  },
};
