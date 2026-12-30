import { HttpStatus } from '@/libs/http';
import { status } from 'elysia';
import type { CookieJar, SessionCookie } from './session-cookie';

export class LogoutAuthController {
  constructor(private readonly sessionCookie: SessionCookie) {}

  logout(cookies: CookieJar) {
    this.sessionCookie.clear(cookies);

    return status(HttpStatus.NO_CONTENT, undefined);
  }
}
