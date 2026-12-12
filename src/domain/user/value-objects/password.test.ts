import { describe, expect, test } from 'bun:test';
import { Password } from './password';

describe('Password', () => {
  test.each([8, 72])('accepts %i characters', (length) => {
    expect(Password.from('x'.repeat(length)).value).toHaveLength(length);
  });

  test.each([7, 73])('refuses %i characters', (length) => {
    expect(() => Password.from('x'.repeat(length))).toThrow(
      expect.objectContaining({ code: 'VALIDATION_ERROR' }),
    );
  });

  test('counts characters, not UTF-16 code units', () => {
    expect(() => Password.from('🔒'.repeat(72))).not.toThrow();
    expect(() => Password.from('🔒'.repeat(73))).toThrow();
  });

  test('keeps surrounding spaces', () => {
    expect(Password.from('  secret  ').value).toBe('  secret  ');
  });
});
