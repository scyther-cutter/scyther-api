import type { PasswordHasher } from '@/application/ports/password-hasher';
import type {
  IssuedToken,
  TokenService,
} from '@/application/ports/token-service';
import { AppError } from '@/domain/errors';
import type { UserRepository } from '@/domain/user/repositories/user-repository';
import { Email } from '@/domain/user/value-objects/email';

export type LoginInput = { email: string; password: string };

export class LoginUseCase {
  private decoyHash?: Promise<string>;

  constructor(
    private readonly userRepository: UserRepository,
    private readonly passwordHasher: PasswordHasher,
    private readonly tokenService: TokenService,
  ) {}

  async execute(input: LoginInput): Promise<IssuedToken> {
    const user = await this.userRepository.findByEmail(
      Email.normalize(input.email),
    );
    const matches = await this.passwordHasher.verify(
      input.password,
      user?.passwordHash ?? (await this.decoy()),
    );

    if (!user || !matches) {
      throw new AppError('INVALID_CREDENTIALS', 'E-mail ou senha incorretos.');
    }

    return this.tokenService.issue(user.id);
  }

  private decoy(): Promise<string> {
    this.decoyHash ??= this.passwordHasher.hash(crypto.randomUUID());
    return this.decoyHash;
  }
}
