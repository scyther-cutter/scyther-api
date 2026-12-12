import { jwtVerify, SignJWT } from 'jose';
import type { Clock } from '@/application/ports/clock';
import type { TokenService } from '@/application/ports/token-service';

const algorithm = 'HS256';

export function joseTokenService(settings: {
  secret: string;
  ttlSeconds: number;
  clock: Clock;
}): TokenService {
  const key = new TextEncoder().encode(settings.secret);
  const epochSeconds = (date: Date) => Math.floor(date.getTime() / 1000);

  return {
    async issue(userId) {
      const issuedAt = epochSeconds(settings.clock.now());
      const expiresAt = issuedAt + settings.ttlSeconds;
      const token = await new SignJWT()
        .setProtectedHeader({ alg: algorithm })
        .setSubject(userId)
        .setIssuedAt(issuedAt)
        .setExpirationTime(expiresAt)
        .sign(key);
      return { token, expiresAt: new Date(expiresAt * 1000) };
    },
    async verify(token) {
      try {
        const { payload } = await jwtVerify(token, key, {
          algorithms: [algorithm],
          currentDate: settings.clock.now(),
          requiredClaims: ['sub', 'exp'],
        });
        return payload.sub;
      } catch {
        return undefined;
      }
    },
  };
}
