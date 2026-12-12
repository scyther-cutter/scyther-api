import logger from '@lucas-pmelo/logger';
import { createApp } from './app';
import { loadConfig } from './config';
import { startTracing } from './observability/tracing';

const config = loadConfig(process.env);
const tracing = startTracing('scyther-api', {
  otlpEndpoint: config.otlpEndpoint,
});
const app = createApp(config);
const server = Bun.serve({ port: config.port, fetch: app.handle });
logger.info({ message: 'Server started', port: config.port });

async function shutdown() {
  await server.stop();
  await app.stop();
  await tracing.shutdown();
  process.exit(0);
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
