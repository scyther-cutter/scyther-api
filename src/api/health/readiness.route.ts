import { HttpStatus } from '@/libs/http';
import logger from '@lucas-pmelo/logger';
import Elysia from 'elysia';

export const readinessRoute = (checkDatabase: () => Promise<unknown>) =>
  new Elysia().get(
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

        return status(HttpStatus.SERVICE_UNAVAILABLE, { status: 'not_ready' });
      }
    },
    {
      detail: {
        tags: ['Readiness'],
        summary: 'Checking API readiness',
      },
    },
  );
