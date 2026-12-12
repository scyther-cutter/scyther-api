import type { PasswordHasher } from '@/application/ports/password-hasher';

export const argon2PasswordHasher: PasswordHasher = {
  hash: (password) => Bun.password.hash(password, { algorithm: 'argon2id' }),
  verify: (password, hash) => Bun.password.verify(password, hash),
};
