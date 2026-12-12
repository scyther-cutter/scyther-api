import { metrics } from '@/observability/metrics';
import openapi from '@elysiajs/openapi';
import logger from '@lucas-pmelo/logger';
import { Elysia } from 'elysia';
import { z } from 'zod';

export type ServerDependencies = {
  checkDatabase: () => Promise<unknown>;
};

export function createServer({ checkDatabase }: ServerDependencies) {
  return new Elysia()
    .use(metrics())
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
          logger.warn({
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
    );
}
