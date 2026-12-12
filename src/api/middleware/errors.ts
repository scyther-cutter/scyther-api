import { Elysia } from 'elysia';
import { AppError, type ErrorCode } from '@/domain/errors';

const statusByCode: Record<ErrorCode, number> = {
  VALIDATION_ERROR: 422,
  EMAIL_TAKEN: 409,
  INVALID_CREDENTIALS: 401,
  UNAUTHORIZED: 401,
};

const errorBody = (code: string, message: string) => ({
  error: { code, message },
});

export function errors() {
  return new Elysia({ name: 'errors' }).onError(
    { as: 'global' },
    ({ code, error, status }) => {
      if (error instanceof AppError) {
        return status(
          statusByCode[error.code],
          errorBody(error.code, error.message),
        );
      }
      if (code === 'VALIDATION' || code === 'PARSE') {
        return status(
          422,
          errorBody('VALIDATION_ERROR', 'Os dados enviados são inválidos.'),
        );
      }
      if (code === 'NOT_FOUND') {
        return status(404, errorBody('NOT_FOUND', 'Recurso não encontrado.'));
      }
    },
  );
}
