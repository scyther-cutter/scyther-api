import type { AuthController } from '@/adapters/input/auth/auth-controller';
import type { TokenService } from '@/application/ports/token-service';
import { authHandlers } from '@/api/handlers/auth';
import { errors } from '@/api/middleware/errors';
import { accessLog } from '@/observability/access-log';
import { routeSpanName } from '@/observability/http-tracing';
import type { Log } from '@/observability/log';
import { metrics } from '@/observability/metrics';
import openapi from '@elysiajs/openapi';
import { Elysia } from 'elysia';
import { z } from 'zod';

export type ServerDependencies = {
  checkDatabase: () => Promise<unknown>;
  log: Log;
  auth: AuthController;
  tokens: TokenService;
};

export function createServer({
  checkDatabase,
  log,
  auth,
  tokens,
}: ServerDependencies) {
  return new Elysia()
    .use(accessLog(log))
    .use(metrics())
    .use(routeSpanName())
    .use(errors())
    .use(
      openapi({
        path: '/docs',
        documentation: {
          info: {
            title: 'Scyther API',
            version: '1.0.0',
            description: 'API for cutting videos',
          },
        },
        mapJsonSchema: { zod: z.toJSONSchema },
      }),
    )
    .get('/health', () => ({ status: 'ok' }), {
      detail: { tags: ['Health'], summary: 'Checking API health' },
    })
    .get(
      '/ready',
      async ({ status }) => {
        try {
          await checkDatabase();
          return { status: 'ready' };
        } catch (error) {
          log.warn({
            message: 'Database is not reachable',
            error: String(error),
          });
          return status(503, { status: 'not_ready' });
        }
      },
      {
        detail: {
          tags: ['Readiness'],
          summary: 'Checking API readiness',
        },
      },
    )
    .use(authHandlers(auth, tokens));
}
