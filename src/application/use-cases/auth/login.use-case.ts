import type { PasswordHasher } from '@/application/ports/password-hasher';
import type { RateLimiter } from '@/application/ports/rate-limiter';
import type {
  IssuedToken,
  TokenService,
} from '@/application/ports/token-service';
import { AppError, TooManyAttemptsError } from '@/domain/errors';
import type { UserRepository } from '@/domain/user/repositories/user-repository';
import { Email } from '@/domain/user/value-objects/email';

export type LoginInput = { email: string; password: string; ip?: string };

export type LoginLimiters = { ip: RateLimiter; email: RateLimiter };

export class LoginUseCase {
  private decoyHash?: Promise<string>;

  constructor(
    private readonly userRepository: UserRepository,
    private readonly passwordHasher: PasswordHasher,
    private readonly tokenService: TokenService,
    private readonly limiters: LoginLimiters,
  ) {}

  async execute(input: LoginInput): Promise<IssuedToken> {
    const email = Email.normalize(input.email);
    if (input.ip) await this.countAttempt(this.limiters.ip, input.ip);
    await this.countAttempt(this.limiters.email, email);

    const user = await this.userRepository.findByEmail(email);
    const matches = await this.passwordHasher.verify(
      input.password,
      user?.passwordHash ?? (await this.decoy()),
    );

    if (!user || !matches) {
      throw new AppError('INVALID_CREDENTIALS', 'E-mail ou senha incorretos.');
    }

    await this.limiters.email.reset(email);
    return this.tokenService.issue(user.id);
  }

  private async countAttempt(limiter: RateLimiter, subject: string) {
    const result = await limiter.hit(subject);
    if (!result.allowed) {
      throw new TooManyAttemptsError(result.retryAfterSeconds);
    }
  }

  private decoy(): Promise<string> {
    this.decoyHash ??= this.passwordHasher.hash(crypto.randomUUID());
    return this.decoyHash;
  }
}
