import { SessionCookie } from '@/adapters/input/http/auth/session-cookie';
import { outbox } from '@/container';
import { errors } from '@/api/middleware/errors';
import { accessLog } from '@/observability/access-log';
import { routeSpanName } from '@/observability/http-tracing';
import { metrics } from '@/observability/metrics';
import openapi from '@elysiajs/openapi';
import logger from '@lucas-pmelo/logger';
import { Elysia } from 'elysia';
import { z } from 'zod';
import { authRoutes } from './auth/auth.routes';
import { healthRoutes } from './health/health.routes';
import { videoRoutes } from './video/video.routes';

export function createServer() {
  return new Elysia()
    .use(accessLog(logger))
    .use(
      metrics({
        countPendingMessages: () => outbox.countPending(),
        oldestPendingSeconds: () => outbox.oldestPendingSeconds(),
      }),
    )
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
          components: {
            securitySchemes: {
              bearerAuth: {
                type: 'http',
                scheme: 'bearer',
                bearerFormat: 'JWT',
              },
              cookieAuth: {
                type: 'apiKey',
                in: 'cookie',
                name: SessionCookie.cookieName,
              },
            },
          },
        },
        mapJsonSchema: { zod: z.toJSONSchema },
      }),
    )
    .use(healthRoutes())
    .use(authRoutes())
    .use(videoRoutes());
}
