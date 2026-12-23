import { AppError } from '@/domain/errors';

export class Filename {
  private static readonly maxLength = 255;

  private constructor(readonly value: string) {}

  static from(raw: string): Filename {
    const length = [...raw].length;
    if (length < 1 || length > Filename.maxLength || raw.includes('\0')) {
      throw new AppError(
        'VALIDATION_ERROR',
        `O nome do arquivo precisa ter de 1 a ${Filename.maxLength} caracteres válidos.`,
      );
    }
    return new Filename(raw);
  }
}
