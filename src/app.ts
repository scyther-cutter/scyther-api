import logger from '@lucas-pmelo/logger';
import { SQL } from 'bun';
import { authController } from '@/adapters/input/auth/auth-controller';
import { joseTokenService } from '@/adapters/output/jwt/jose-token-service';
import { argon2PasswordHasher } from '@/adapters/output/password/argon2-password-hasher';
import { postgresUserRepository } from '@/adapters/output/postgres/user-repository';
import { createServer } from '@/api/server';
import { getCurrentUser } from '@/application/use-cases/auth/get-current-user';
import { login } from '@/application/use-cases/auth/login';
import { register } from '@/application/use-cases/auth/register';
import type { Clock } from '@/application/ports/clock';
import type { Config } from '@/config';
import { traceRequests } from '@/observability/http-tracing';
import type { Log } from '@/observability/log';

const systemClock: Clock = { now: () => new Date() };

export type AppDependencies = {
  clock?: Clock;
  log?: Log;
};

export type App = {
  handle(request: Request): Promise<Response>;
  stop(): Promise<void>;
};

export function createApp(
  config: Config,
  dependencies: AppDependencies = {},
): App {
  const log = dependencies.log ?? logger;
  const clock = dependencies.clock ?? systemClock;
  const sql = new SQL(config.databaseUrl, { connectionTimeout: 3 });
  const users = postgresUserRepository(sql);
  const tokens = joseTokenService({
    secret: config.jwtSecret,
    ttlSeconds: config.jwtTtlSeconds,
    clock,
  });

  const auth = authController({
    register: register({ users, hasher: argon2PasswordHasher, clock }),
    login: login({ users, hasher: argon2PasswordHasher, tokens }),
    getCurrentUser: getCurrentUser({ users }),
  });
  const server = createServer({
    checkDatabase: () => sql`SELECT 1`,
    log,
    auth,
    tokens,
  });

  return {
    handle: traceRequests((request) => server.handle(request)),
    stop: () => sql.close(),
  };
}
