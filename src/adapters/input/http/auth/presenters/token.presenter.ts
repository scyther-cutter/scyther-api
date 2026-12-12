import type { IssuedToken } from '@/application/ports/token-service';

export const TokenPresenter = {
  toHttp: (issued: IssuedToken) => ({
    token: issued.token,
    expiresAt: issued.expiresAt.toISOString(),
  }),
};
