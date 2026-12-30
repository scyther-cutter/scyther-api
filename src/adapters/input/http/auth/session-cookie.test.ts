import { describe, expect, test } from 'bun:test';
import { cookieJar } from '@test/support/fakes';
import { SessionCookie } from './session-cookie';

const attributes = {
  httpOnly: true,
  sameSite: 'strict' as const,
  path: '/',
};

describe('SessionCookie', () => {
  test.each([true, false])(
    'keeps the token for the whole session, with secure = %p',
    (secure) => {
      const cookies = cookieJar();

      new SessionCookie({ secure, maxAgeSeconds: 600 }).write(cookies, 'token');

      expect(cookies.scyther_session!.cookie).toEqual({
        ...attributes,
        value: 'token',
        maxAge: 600,
        secure,
      });
      expect(SessionCookie.read(cookies)).toBe('token');
    },
  );

  test('expires the cookie at once when cleared', () => {
    const cookies = cookieJar('token');

    new SessionCookie({ secure: false, maxAgeSeconds: 600 }).clear(cookies);

    expect(cookies.scyther_session!.cookie).toEqual({
      ...attributes,
      value: '',
      maxAge: 0,
      secure: false,
    });
  });

  test('reads nothing without a cookie or with one that is not text', () => {
    expect(SessionCookie.read(cookieJar())).toBeUndefined();
    expect(SessionCookie.read(cookieJar({ sub: 'user-1' }))).toBeUndefined();
  });
});
