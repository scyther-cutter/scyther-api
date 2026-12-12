import { AppError } from '@/domain/errors';

export class Password {
  static readonly minLength = 8;
  static readonly maxLength = 72;

  private constructor(readonly value: string) {}

  static from(raw: string): Password {
    if (raw.length < Password.minLength || raw.length > Password.maxLength) {
      throw new AppError(
        'VALIDATION_ERROR',
        `A senha precisa ter de ${Password.minLength} a ${Password.maxLength} caracteres.`,
      );
    }
    return new Password(raw);
  }
}
