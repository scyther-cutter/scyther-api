export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'EMAIL_TAKEN'
  | 'INVALID_CREDENTIALS'
  | 'UNAUTHORIZED'
  | 'TOO_MANY_ATTEMPTS'
  | 'TOO_LARGE'
  | 'VIDEO_NOT_FOUND'
  | 'UPLOAD_EXPIRED'
  | 'SIZE_MISMATCH'
  | 'NOT_READY'
  | 'EXPIRED'
  | 'NOT_REPROCESSABLE'
  | 'VIDEO_ACTIVE';

export class AppError extends Error {
  constructor(
    readonly code: ErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export class TooManyAttemptsError extends AppError {
  constructor(readonly retryAfterSeconds: number) {
    super(
      'TOO_MANY_ATTEMPTS',
      'Muitas tentativas de login. Tente de novo mais tarde.',
    );
  }
}

export const unauthorized = () =>
  new AppError('UNAUTHORIZED', 'Sessão inválida ou expirada.');

export const videoNotFound = () =>
  new AppError('VIDEO_NOT_FOUND', 'Vídeo não encontrado.');

export const uploadExpired = () =>
  new AppError(
    'UPLOAD_EXPIRED',
    'O prazo deste upload acabou. Envie o vídeo de novo.',
  );

export const videoExpired = () =>
  new AppError('EXPIRED', 'Este vídeo expirou. Envie-o de novo.');
