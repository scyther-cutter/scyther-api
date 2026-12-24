import {
  config,
  messagePublisher,
  redis,
  redisSubscriber,
  sql,
} from '@/container';
import logger from '@lucas-pmelo/logger';
import { createApp } from './app';
import { startTracing } from './observability/tracing';

const tracing = startTracing('scyther-api', {
  otlpEndpoint: config.otlpEndpoint,
});
const app = createApp();
const server = app.listen(config.port);

app.start();

logger.info({ message: 'Server started', port: config.port });

async function shutdown() {
  await Promise.all([server.stop(), app.stop()]);
  await messagePublisher.close();
  redisSubscriber.close();
  redis.close();
  await sql.close();
  await tracing.shutdown();

  process.exit(0);
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
