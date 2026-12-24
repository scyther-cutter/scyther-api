export type ErrorCode =
  | 'VALIDATION_ERROR'
  | 'EMAIL_TAKEN'
  | 'INVALID_CREDENTIALS'
  | 'UNAUTHORIZED'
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

export const unauthorized = () =>
  new AppError('UNAUTHORIZED', 'Sessão inválida ou expirada.');

export const videoNotFound = () =>
  new AppError('VIDEO_NOT_FOUND', 'Vídeo não encontrado.');

export const videoExpired = () =>
  new AppError('EXPIRED', 'Este vídeo expirou. Envie-o de novo.');
