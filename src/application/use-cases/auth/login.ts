import type { PasswordHasher } from '@/application/ports/password-hasher';
import type {
  IssuedToken,
  TokenService,
} from '@/application/ports/token-service';
import { AppError } from '@/domain/errors';
import type { UserRepository } from '@/domain/user/repositories/user-repository';
import { Email } from '@/domain/user/value-objects/email';

export type LoginInput = { email: string; password: string };

export function login(dependencies: {
  users: UserRepository;
  hasher: PasswordHasher;
  tokens: TokenService;
}) {
  const decoyHash = dependencies.hasher.hash(crypto.randomUUID());

  return async (input: LoginInput): Promise<IssuedToken> => {
    const user = await dependencies.users.findByEmail(
      Email.normalize(input.email),
    );
    const matches = await dependencies.hasher.verify(
      input.password,
      user?.passwordHash ?? (await decoyHash),
    );
    if (!user || !matches) {
      throw new AppError('INVALID_CREDENTIALS', 'E-mail ou senha incorretos.');
    }
    return dependencies.tokens.issue(user.id);
  };
}
