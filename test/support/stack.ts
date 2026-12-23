import { join } from 'node:path';
import { CreateBucketCommand, S3Client } from '@aws-sdk/client-s3';
import { PostgreSqlContainer } from '@testcontainers/postgresql';
import { SQL } from 'bun';
import { GenericContainer, Wait } from 'testcontainers';
import { migrate } from '@/database/migrate';

const fixtures = join(import.meta.dir, '..', 'fixtures');

export type S3Settings = {
  endpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
};

export type Stack = {
  postgresUrl: string;
  amqpUrl: string;
  redisUrl: string;
  s3: S3Settings;
  createDatabase(): Promise<string>;
  rabbitmqctl(...args: string[]): Promise<void>;
};

let started: Promise<Stack> | undefined;

export function startStack(): Promise<Stack> {
  started ??= start();
  return started;
}

async function start(): Promise<Stack> {
  const [postgres, rabbit, redis, s3] = await Promise.all([
    new PostgreSqlContainer('postgres:17-alpine').start(),
    new GenericContainer('rabbitmq:4.2-management-alpine')
      .withCopyFilesToContainer([
        {
          source: join(fixtures, 'rabbitmq.conf'),
          target: '/etc/rabbitmq/conf.d/20-scyther.conf',
        },
        {
          source: join(fixtures, 'definitions.json'),
          target: '/etc/rabbitmq/definitions.json',
        },
      ])
      .withExposedPorts(5672)
      .withWaitStrategy(Wait.forLogMessage('Server startup complete'))
      .withStartupTimeout(120_000)
      .start(),
    new GenericContainer('redis:7.4-alpine').withExposedPorts(6379).start(),
    new GenericContainer('rustfs/rustfs:1.0.5')
      .withEnvironment({
        RUSTFS_ACCESS_KEY: 'scyther',
        RUSTFS_SECRET_KEY: 'scyther-secret',
        RUSTFS_ADDRESS: ':9000',
      })
      .withExposedPorts(9000)
      .withWaitStrategy(Wait.forHttp('/health', 9000))
      .start(),
  ]);

  const s3Settings: S3Settings = {
    endpoint: `http://${s3.getHost()}:${s3.getMappedPort(9000)}`,
    region: 'us-east-1',
    bucket: 'scyther-videos',
    accessKeyId: 'scyther',
    secretAccessKey: 'scyther-secret',
  };
  await createS3Client(s3Settings).send(
    new CreateBucketCommand({ Bucket: s3Settings.bucket }),
  );

  const postgresUrl = postgres.getConnectionUri();
  return {
    postgresUrl,
    amqpUrl: `amqp://scyther:scyther@${rabbit.getHost()}:${rabbit.getMappedPort(5672)}`,
    redisUrl: `redis://${redis.getHost()}:${redis.getMappedPort(6379)}`,
    s3: s3Settings,
    createDatabase: () => createDatabase(postgresUrl),
    async rabbitmqctl(...args) {
      const { exitCode, output } = await rabbit.exec(['rabbitmqctl', ...args]);
      if (exitCode !== 0) throw new Error(output);
    },
  };
}

async function createDatabase(postgresUrl: string): Promise<string> {
  const name = `test_${Bun.randomUUIDv7().replaceAll('-', '')}`;
  const admin = new SQL(postgresUrl);
  await admin.unsafe(`CREATE DATABASE ${name}`);
  await admin.close();

  const url = new URL(postgresUrl);
  url.pathname = `/${name}`;
  const sql = new SQL(url.toString());
  await migrate(sql);
  await sql.close();
  return url.toString();
}

export function createS3Client(settings: S3Settings) {
  return new S3Client({
    endpoint: settings.endpoint,
    region: settings.region,
    forcePathStyle: true,
    credentials: {
      accessKeyId: settings.accessKeyId,
      secretAccessKey: settings.secretAccessKey,
    },
  });
}
