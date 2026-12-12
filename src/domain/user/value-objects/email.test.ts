import { describe, expect, test } from 'bun:test';
import { Email } from './email';

describe('Email', () => {
  test('trims and lowercases the address', () => {
    expect(Email.from('  Ada@Example.COM ').value).toBe('ada@example.com');
  });

  test.each([
    '',
    'no-at-sign',
    'a@b',
    'a b@example.com',
    `${'a'.repeat(250)}@x.io`,
  ])('refuses %p', (raw) => {
    expect(() => Email.from(raw)).toThrow(
      expect.objectContaining({ code: 'VALIDATION_ERROR' }),
    );
  });

  test('normalize does not validate the format', () => {
    expect(Email.normalize(' Not-An-Email ')).toBe('not-an-email');
  });
});
