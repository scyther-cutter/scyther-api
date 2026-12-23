import { AppError } from '@/domain/errors';

export type VideoPosition = { createdAt: Date; id: string };

const position =
  /^([12]\d{3}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z)\|([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})$/;

const invalidCursor = () =>
  new AppError('VALIDATION_ERROR', 'O cursor da listagem é inválido.');

export const VideoCursor = {
  encode: ({ createdAt, id }: VideoPosition): string =>
    Buffer.from(`${createdAt.toISOString()}|${id}`).toString('base64url'),

  decode(cursor: string): VideoPosition {
    const [, instant, id] =
      position.exec(Buffer.from(cursor, 'base64url').toString()) ?? [];
    if (!instant || !id) throw invalidCursor();

    const createdAt = new Date(instant);
    if (Number.isNaN(createdAt.getTime())) throw invalidCursor();
    return { createdAt, id };
  },
};
