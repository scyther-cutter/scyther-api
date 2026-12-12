import type { Clock } from '@/application/ports/clock';
import type { PasswordHasher } from '@/application/ports/password-hasher';
import type { User } from '@/domain/user/entities/user';
import type { UserRepository } from '@/domain/user/repositories/user-repository';
import { Email } from '@/domain/user/value-objects/email';
import { Password } from '@/domain/user/value-objects/password';
import { UserName } from '@/domain/user/value-objects/user-name';

export type RegisterInput = { name: string; email: string; password: string };

export function register(dependencies: {
  users: UserRepository;
  hasher: PasswordHasher;
  clock: Clock;
}) {
  return async (input: RegisterInput): Promise<User> => {
    const name = UserName.from(input.name);
    const email = Email.from(input.email);
    const password = Password.from(input.password);

    const user: User = {
      id: Bun.randomUUIDv7(),
      name: name.value,
      email: email.value,
      passwordHash: await dependencies.hasher.hash(password.value),
      createdAt: dependencies.clock.now(),
    };
    await dependencies.users.create(user);
    return user;
  };
}
