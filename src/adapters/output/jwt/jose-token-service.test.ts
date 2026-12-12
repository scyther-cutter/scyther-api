import { describe, expect, test } from 'bun:test';
import type { Clock } from '@/application/ports/clock';
import { JoseTokenService } from './jose-token-service';

const secret = 'a-secret-with-at-least-32-characters';

const movableClock = (iso: string) => {
  let current = new Date(iso);
  const clock: Clock = { now: () => current };
  return {
    clock,
    advance: (seconds: number) => {
      current = new Date(current.getTime() + seconds * 1000);
    },
  };
};

const claimsOf = (token: string) =>
  JSON.parse(Buffer.from(token.split('.')[1]!, 'base64url').toString());

describe('JoseTokenService', () => {
  test('issues an HS256 token for the user with the configured lifetime', async () => {
    const { clock } = movableClock('2026-12-12T12:00:00Z');
    const tokens = new JoseTokenService({ secret, ttlSeconds: 3600, clock });

    const { token, expiresAt } = await tokens.issue('user-1');

    expect(expiresAt).toEqual(new Date('2026-12-12T13:00:00Z'));
    expect(
      JSON.parse(Buffer.from(token.split('.')[0]!, 'base64url').toString()),
    ).toEqual({ alg: 'HS256' });
    expect(claimsOf(token)).toEqual({
      sub: 'user-1',
      iat: 1_797_076_800,
      exp: 1_797_080_400,
    });
  });

  test('verifies its own token until it expires', async () => {
    const { clock, advance } = movableClock('2026-12-12T12:00:00Z');
    const tokens = new JoseTokenService({ secret, ttlSeconds: 60, clock });
    const { token } = await tokens.issue('user-1');

    advance(59);
    expect(await tokens.verify(token)).toBe('user-1');

    advance(1);
    expect(await tokens.verify(token)).toBeUndefined();
  });

  test('refuses a token signed with another secret', async () => {
    const { clock } = movableClock('2026-12-12T12:00:00Z');
    const other = new JoseTokenService({
      secret: 'another-secret-with-32-characters!!',
      ttlSeconds: 60,
      clock,
    });
    const { token } = await other.issue('user-1');

    const tokens = new JoseTokenService({ secret, ttlSeconds: 60, clock });

    expect(await tokens.verify(token)).toBeUndefined();
  });

  test('refuses garbage', async () => {
    const { clock } = movableClock('2026-12-12T12:00:00Z');
    const tokens = new JoseTokenService({ secret, ttlSeconds: 60, clock });

    expect(await tokens.verify('not.a.token')).toBeUndefined();
  });
});
