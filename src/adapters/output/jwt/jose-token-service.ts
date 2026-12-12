import type { Clock } from '@/application/ports/clock';
import type {
  IssuedToken,
  TokenService,
} from '@/application/ports/token-service';
import { jwtVerify, SignJWT } from 'jose';

const algorithm = 'HS256';

const epochSeconds = (date: Date) => Math.floor(date.getTime() / 1000);

export type JoseTokenSettings = {
  secret: string;
  ttlSeconds: number;
  clock: Clock;
};

export class JoseTokenService implements TokenService {
  private readonly key: Uint8Array;

  constructor(private readonly settings: JoseTokenSettings) {
    this.key = new TextEncoder().encode(settings.secret);
  }

  async issue(userId: string): Promise<IssuedToken> {
    const issuedAt = epochSeconds(this.settings.clock.now());
    const expiresAt = issuedAt + this.settings.ttlSeconds;
    const token = await new SignJWT()
      .setProtectedHeader({ alg: algorithm })
      .setSubject(userId)
      .setIssuedAt(issuedAt)
      .setExpirationTime(expiresAt)
      .sign(this.key);
    return { token, expiresAt: new Date(expiresAt * 1000) };
  }

  async verify(token: string): Promise<string | undefined> {
    try {
      const { payload } = await jwtVerify(token, this.key, {
        algorithms: [algorithm],
        currentDate: this.settings.clock.now(),
        requiredClaims: ['sub', 'exp'],
      });
      return payload.sub;
    } catch {
      return undefined;
    }
  }
}
