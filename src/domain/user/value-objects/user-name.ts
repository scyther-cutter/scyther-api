import { AppError } from '@/domain/errors';

export class UserName {
  private static readonly maxLength = 100;

  private constructor(readonly value: string) {}

  static from(raw: string): UserName {
    const value = raw.trim();
    const length = [...value].length;
    if (length < 1 || length > UserName.maxLength) {
      throw new AppError(
        'VALIDATION_ERROR',
        `O nome precisa ter de 1 a ${UserName.maxLength} caracteres.`,
      );
    }
    return new UserName(value);
  }
}
