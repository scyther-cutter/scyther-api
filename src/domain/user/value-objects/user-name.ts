import { AppError } from '@/domain/errors';

export class UserName {
  static readonly maxLength = 100;

  private constructor(readonly value: string) {}

  static from(raw: string): UserName {
    const value = raw.trim();
    if (value.length < 1 || value.length > UserName.maxLength) {
      throw new AppError(
        'VALIDATION_ERROR',
        `O nome precisa ter de 1 a ${UserName.maxLength} caracteres.`,
      );
    }
    return new UserName(value);
  }
}
