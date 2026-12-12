import type { Clock } from '@/application/ports/clock';
import type { PasswordHasher } from '@/application/ports/password-hasher';
import type { TokenService } from '@/application/ports/token-service';
import { AppError } from '@/domain/errors';
import type { User } from '@/domain/user/entities/user';
import type { UserRepository } from '@/domain/user/repositories/user-repository';

export class InMemoryUserRepository implements UserRepository {
  readonly users: User[] = [];

  async create(user: User): Promise<void> {
    if (this.users.some((existing) => existing.email === user.email)) {
      throw new AppError('EMAIL_TAKEN', 'Este e-mail já está em uso.');
    }
    this.users.push(user);
  }

  async findByEmail(email: string): Promise<User | undefined> {
    return this.users.find((user) => user.email === email);
  }

  async findById(id: string): Promise<User | undefined> {
    return this.users.find((user) => user.id === id);
  }
}

export class FakePasswordHasher implements PasswordHasher {
  readonly verified: string[] = [];

  async hash(password: string): Promise<string> {
    return `hashed:${password}`;
  }

  async verify(password: string, hash: string): Promise<boolean> {
    this.verified.push(hash);
    return hash === `hashed:${password}`;
  }
}

export class FakeTokenService implements TokenService {
  async issue(userId: string) {
    return {
      token: `token-for:${userId}`,
      expiresAt: new Date('2026-12-12T13:00:00Z'),
    };
  }

  async verify(token: string): Promise<string | undefined> {
    return token.startsWith('token-for:')
      ? token.slice('token-for:'.length)
      : undefined;
  }
}

export const fixedClock = (iso = '2026-12-12T12:00:00Z'): Clock => ({
  now: () => new Date(iso),
});

export const aUser = (overrides: Partial<User> = {}): User => ({
  id: '0193f2a1-0000-7000-8000-000000000001',
  name: 'Grace Hopper',
  email: 'grace@example.com',
  passwordHash: 'hashed:correct horse',
  createdAt: new Date('2026-12-01T10:00:00Z'),
  ...overrides,
});
