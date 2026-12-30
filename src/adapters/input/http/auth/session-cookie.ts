import type { Cookie } from 'elysia';

export type CookieJar = Record<string, Cookie<unknown>>;

export type SessionCookieSettings = { secure: boolean; maxAgeSeconds: number };

export class SessionCookie {
  static readonly cookieName = 'scyther_session';

  constructor(private readonly settings: SessionCookieSettings) {}

  static read(cookies: CookieJar): string | undefined {
    const value = cookies[SessionCookie.cookieName]?.value;
    return typeof value === 'string' ? value : undefined;
  }

  write(cookies: CookieJar, token: string) {
    this.set(cookies, token, this.settings.maxAgeSeconds);
  }

  clear(cookies: CookieJar) {
    this.set(cookies, '', 0);
  }

  private set(cookies: CookieJar, value: string, maxAge: number) {
    cookies[SessionCookie.cookieName]!.set({
      value,
      maxAge,
      httpOnly: true,
      sameSite: 'strict',
      path: '/',
      secure: this.settings.secure,
    });
  }
}
