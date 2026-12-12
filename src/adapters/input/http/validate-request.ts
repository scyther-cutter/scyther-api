import { AppError } from '@/domain/errors';
import { validateSchemaZod } from '@lucas-pmelo/validator';
import type { ZodType } from 'zod';

export function validateRequest<T>(schema: ZodType<T>, request: unknown): T {
  const { data, errors } = validateSchemaZod(schema, request as T);

  if (errors || data === undefined) {
    throw new AppError('VALIDATION_ERROR', 'Os dados enviados são inválidos.');
  }

  return data;
}
