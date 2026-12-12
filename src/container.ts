import { JoseTokenService } from '@/adapters/output/jwt/jose-token-service';
import { argon2PasswordHasher } from '@/adapters/output/password/argon2-password-hasher';
import { PostgresUserRepository } from '@/adapters/output/postgres/user-repository';
import { systemClock } from '@/adapters/output/clock/system-clock';
import { loadConfig } from '@/config';
import { SQL } from 'bun';

export const config = loadConfig(process.env);

export const sql = new SQL(config.databaseUrl, { connectionTimeout: 3 });

export const checkDatabase = () => sql`SELECT 1`;

export const clock = systemClock;

export const passwordHasher = argon2PasswordHasher;

export const userRepository = new PostgresUserRepository(sql);

export const tokenService = new JoseTokenService({
  secret: config.jwtSecret,
  ttlSeconds: config.jwtTtlSeconds,
  clock,
});
