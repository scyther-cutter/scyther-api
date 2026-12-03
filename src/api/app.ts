import openapi from '@elysiajs/openapi';
import logger from '@lucas-pmelo/logger';
import { Elysia } from 'elysia';
import { z } from 'zod';
import { metrics } from '@/observability/metrics';

export type AppDependencies = {
  checkDatabase: () => Promise<unknown>;
};

export function createApp({ checkDatabase }: AppDependencies) {
  return new Elysia()
    .use(metrics())
    .use(
      openapi({
        path: '/docs',
        documentation: { info: { title: 'Scyther API', version: '1.0.0' } },
        mapJsonSchema: { zod: z.toJSONSchema },
      }),
    )
    .get('/health', () => ({ status: 'ok' }), {
      detail: { tags: ['Operação'], summary: 'O processo está de pé' },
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
          tags: ['Operação'],
          summary: 'O serviço consegue atender requisições',
        },
      },
    );
}
