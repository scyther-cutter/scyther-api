import { AppError } from '@/domain/errors';

const shape = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export class Email {
  private constructor(readonly value: string) {}

  static normalize(raw: string): string {
    return raw.trim().toLowerCase();
  }

  static from(raw: string): Email {
    const value = Email.normalize(raw);
    if (value.length > 254 || !shape.test(value)) {
      throw new AppError('VALIDATION_ERROR', 'Informe um e-mail válido.');
    }
    return new Email(value);
  }
}
