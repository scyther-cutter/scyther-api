import { describe, expect, test } from 'bun:test';
import { Filename } from './filename';

describe('Filename', () => {
  test.each(['a', '🎬'.repeat(255), ' ../spaces and slashes.mp4 '])(
    'keeps %p as it is',
    (raw) => {
      expect(Filename.from(raw).value).toBe(raw);
    },
  );

  test.each(['', 'x'.repeat(256), 'nul\0.mp4'])('refuses %p', (raw) => {
    expect(() => Filename.from(raw)).toThrow(
      expect.objectContaining({ code: 'VALIDATION_ERROR' }),
    );
  });
});
