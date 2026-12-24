import { describe, expect, test } from 'bun:test';
import { clientIp } from './client-ip';

describe('clientIp', () => {
  test.each([
    ['the only address', '203.0.113.7', '203.0.113.7'],
    [
      'the last address, added by the ingress',
      '10.0.0.1, 203.0.113.7',
      '203.0.113.7',
    ],
    ['an IPv6 address', '10.0.0.1,2001:db8::7', '2001:db8::7'],
    ['nothing from an empty header', '', undefined],
  ])('reads %s', (_, forwardedFor, expected) => {
    expect(clientIp(new Headers({ 'x-forwarded-for': forwardedFor }))).toBe(
      expected,
    );
  });

  test('is unknown without the header', () => {
    expect(clientIp(new Headers())).toBeUndefined();
  });
});
