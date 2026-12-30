import { expect, test } from 'bun:test';
import { cookieJar } from '@test/support/fakes';
import { LogoutAuthController } from './logout.controller';
import { SessionCookie } from './session-cookie';

test('answers 204 and erases the session cookie', () => {
  const cookies = cookieJar('token');
  const controller = new LogoutAuthController(
    new SessionCookie({ secure: true, maxAgeSeconds: 3600 }),
  );

  const response = controller.logout(cookies);

  expect(response.code).toBe(204);
  expect(cookies.scyther_session).toMatchObject({ value: '', maxAge: 0 });
});
