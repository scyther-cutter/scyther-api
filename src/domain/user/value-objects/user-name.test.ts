import { describe, expect, test } from 'bun:test';
import { UserName } from './user-name';

describe('UserName', () => {
  test('trims the name', () => {
    expect(UserName.from('  Ada Lovelace ').value).toBe('Ada Lovelace');
  });

  test('accepts 1 and 100 characters', () => {
    expect(UserName.from('A').value).toBe('A');
    expect(UserName.from('é'.repeat(100)).value).toHaveLength(100);
  });

  test.each(['', '   ', 'x'.repeat(101)])('refuses %p', (raw) => {
    expect(() => UserName.from(raw)).toThrow(
      expect.objectContaining({ code: 'VALIDATION_ERROR' }),
    );
  });
});
