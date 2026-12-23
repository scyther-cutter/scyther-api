import { afterAll, expect, test } from 'bun:test';
import { AmqpMessagePublisher } from '@/adapters/output/amqp/amqp-message-publisher';
import { processVideoCommand } from '@/domain/video/messages/process-video-command';
import { aVideo } from './support/fakes';
import { startStack } from './support/stack';
import { startTcpProxy } from './support/tcp-proxy';

const url = new URL((await startStack()).amqpUrl);
const broker = await startTcpProxy({
  host: url.hostname,
  port: Number(url.port),
});
url.host = `127.0.0.1:${broker.port}`;
const publisher = new AmqpMessagePublisher({
  url: url.toString(),
  timeoutMs: 500,
});

const message = {
  routingKey: 'cmd.video.process',
  body: processVideoCommand(aVideo(), 'grace@example.com', new Date()),
  headers: {},
};

afterAll(() => publisher.close());

test('gives up on a broker that stops answering and reconnects', async () => {
  await publisher.publish(message);
  broker.freezeOpenConnections();

  await expect(publisher.publish(message)).rejects.toThrow(
    'not confirmed in time',
  );

  await publisher.publish(message);
});
