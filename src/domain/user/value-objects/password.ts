import { AppError } from '@/domain/errors';

export class Password {
  private static readonly minLength = 8;
  private static readonly maxLength = 72;

  private constructor(readonly value: string) {}

  static from(raw: string): Password {
    const length = [...raw].length;
    if (length < Password.minLength || length > Password.maxLength) {
      throw new AppError(
        'VALIDATION_ERROR',
        `A senha precisa ter de ${Password.minLength} a ${Password.maxLength} caracteres.`,
      );
    }
    return new Password(raw);
  }
}
