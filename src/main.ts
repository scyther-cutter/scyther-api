import { config, messagePublisher, redis, sql } from '@/container';
import logger from '@lucas-pmelo/logger';
import { createApp } from './app';
import { startTracing } from './observability/tracing';

const tracing = startTracing('scyther-api', {
  otlpEndpoint: config.otlpEndpoint,
});
const app = createApp();
const server = Bun.serve({ port: config.port, fetch: app.handle });

app.start();

logger.info({ message: 'Server started', port: config.port });

async function shutdown() {
  await server.stop();
  await app.stop();
  await messagePublisher.close();
  redis.close();
  await sql.close();
  await tracing.shutdown();

  process.exit(0);
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
