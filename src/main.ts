import logger from '@lucas-pmelo/logger';
import { SQL } from 'bun';
import { createServer } from './api/server';
import { loadConfig } from './config';

const config = loadConfig(process.env);
const sql = new SQL(config.databaseUrl, { connectionTimeout: 3 });
const server = createServer({ checkDatabase: () => sql`SELECT 1` }).listen(
  config.port,
);
logger.info({ message: 'Server started', port: config.port });

async function shutdown() {
  await server.stop();
  await sql.close();
  process.exit(0);
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
