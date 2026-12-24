import {
  AppError,
  TooManyAttemptsError,
  type ErrorCode,
} from '@/domain/errors';
import { HttpStatus } from '@/libs/http';
import logger from '@lucas-pmelo/logger';
import { Elysia } from 'elysia';

const statusByCode: Record<ErrorCode, number> = {
  VALIDATION_ERROR: HttpStatus.UNPROCESSABLE_ENTITY,
  EMAIL_TAKEN: HttpStatus.CONFLICT,
  INVALID_CREDENTIALS: HttpStatus.UNAUTHORIZED,
  UNAUTHORIZED: HttpStatus.UNAUTHORIZED,
  TOO_MANY_ATTEMPTS: HttpStatus.TOO_MANY_REQUESTS,
  TOO_LARGE: HttpStatus.PAYLOAD_TOO_LARGE,
  VIDEO_NOT_FOUND: HttpStatus.NOT_FOUND,
  UPLOAD_EXPIRED: HttpStatus.CONFLICT,
  SIZE_MISMATCH: HttpStatus.UNPROCESSABLE_ENTITY,
  NOT_READY: HttpStatus.CONFLICT,
  EXPIRED: HttpStatus.GONE,
  NOT_REPROCESSABLE: HttpStatus.CONFLICT,
  VIDEO_ACTIVE: HttpStatus.CONFLICT,
};

const errorBody = (code: string, message: string) => ({
  error: { code, message },
});

export function errors() {
  return new Elysia({ name: 'errors' }).onError(
    { as: 'global' },
    ({ code, error, set, status }) => {
      const internalError = () =>
        status(
          HttpStatus.INTERNAL_SERVER_ERROR,
          errorBody('INTERNAL_ERROR', 'Erro interno do servidor.'),
        );

      if (error instanceof TooManyAttemptsError) {
        set.headers['retry-after'] = String(error.retryAfterSeconds);
      }
      if (error instanceof AppError) {
        return status(
          statusByCode[error.code],
          errorBody(error.code, error.message),
        );
      }
      if (code === 'VALIDATION' && error.type === 'response') {
        logger.error({
          message: 'Response does not match its schema',
          error: String(error),
        });
        return internalError();
      }
      if (code === 'PARSE' || code === 'VALIDATION') {
        return status(
          HttpStatus.UNPROCESSABLE_ENTITY,
          errorBody('VALIDATION_ERROR', 'Os dados enviados são inválidos.'),
        );
      }
      if (code === 'NOT_FOUND') {
        return status(
          HttpStatus.NOT_FOUND,
          errorBody('NOT_FOUND', 'Recurso não encontrado.'),
        );
      }

      logger.error({ message: 'Unexpected error', error: String(error) });
      return internalError();
    },
  );
}
