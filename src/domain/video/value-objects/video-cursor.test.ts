import { describe, expect, test } from 'bun:test';
import { VideoCursor } from './video-cursor';

const encoded = (text: string) => Buffer.from(text).toString('base64url');
const id = '0193f2a1-0000-7000-8000-0000000000a1';

describe('VideoCursor', () => {
  test('restores the position it was made from', () => {
    const position = { createdAt: new Date('2026-12-12T11:00:00.123Z'), id };

    expect(VideoCursor.decode(VideoCursor.encode(position))).toEqual(position);
  });

  test.each([
    ['an empty cursor', ''],
    ['text that was not encoded', '***'],
    ['a position without id', encoded('2026-12-12T11:00:00.123Z')],
    ['an id that is not a UUID', encoded('2026-12-12T11:00:00.123Z|x')],
    ['a date that does not exist', encoded(`2026-13-45T11:00:00.123Z|${id}`)],
    ['a date the database refuses', encoded(`0000-01-01T00:00:00.000Z|${id}`)],
  ])('refuses %s', (_, cursor) => {
    expect(() => VideoCursor.decode(cursor)).toThrow(
      expect.objectContaining({ code: 'VALIDATION_ERROR' }),
    );
  });
});
