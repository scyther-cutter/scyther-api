import logger from '@lucas-pmelo/logger';
import { SQL } from 'bun';
import { loadConfig } from './config';
import { migrate } from './database/migrate';

const sql = new SQL(loadConfig(process.env).databaseUrl);
const applied = await migrate(sql);
logger.info({ message: 'Migrations finished', applied });
await sql.close();
