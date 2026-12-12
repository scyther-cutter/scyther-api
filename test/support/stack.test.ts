import { describe, expect, test } from 'bun:test';
import { GetObjectCommand, PutObjectCommand } from '@aws-sdk/client-s3';
import amqp from 'amqplib';
import { RedisClient, SQL } from 'bun';
import { createS3Client, startStack } from './stack';

const stack = await startStack();

describe('test stack', () => {
  test('gives a database with the migrations applied', async () => {
    const sql = new SQL(await stack.createDatabase());
    const rows: { tablename: string }[] =
      await sql`SELECT tablename FROM pg_tables WHERE tablename = 'videos'`;
    await sql.close();

    expect(rows).toHaveLength(1);
  });

  test('routes messages published on scyther.events', async () => {
    const connection = await amqp.connect(stack.amqpUrl);
    const channel = await connection.createChannel();
    const { queue } = await channel.assertQueue('', { exclusive: true });
    await channel.bindQueue(queue, 'scyther.events', 'evt.video.#');

    channel.publish('scyther.events', 'evt.video.completed', Buffer.from('hi'));
    const message = await waitFor(() => channel.get(queue, { noAck: true }));
    await connection.close();

    expect(message.content.toString()).toBe('hi');
  });

  test('delivers redis PUBLISH to subscribers', async () => {
    const subscriber = new RedisClient(stack.redisUrl);
    const publisher = new RedisClient(stack.redisUrl);
    const received = new Promise<string>((resolve) =>
      subscriber.subscribe('video:1:progress', (message) => resolve(message)),
    );
    await Bun.sleep(50);

    await publisher.publish('video:1:progress', '42');

    expect(await received).toBe('42');
    subscriber.close();
    publisher.close();
  });

  test('stores objects in the bucket', async () => {
    const s3 = createS3Client(stack.s3);
    await s3.send(
      new PutObjectCommand({ Bucket: stack.s3.bucket, Key: 'k', Body: 'v' }),
    );

    const object = await s3.send(
      new GetObjectCommand({ Bucket: stack.s3.bucket, Key: 'k' }),
    );

    expect(await object.Body?.transformToString()).toBe('v');
  });
});

async function waitFor<T>(attempt: () => Promise<T | false>): Promise<T> {
  for (let i = 0; i < 50; i++) {
    const result = await attempt();
    if (result) return result;
    await Bun.sleep(20);
  }
  throw new Error('timed out');
}
