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
  | 'EXPIRED';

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
