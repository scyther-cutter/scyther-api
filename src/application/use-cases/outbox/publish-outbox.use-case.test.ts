import { describe, expect, test } from 'bun:test';
import { processVideoCommand } from '@/domain/video/messages/process-video-command';
import {
  aVideo,
  FakeMessagePublisher,
  InMemoryOutbox,
} from '../../../../test/support/fakes';
import { PublishOutboxUseCase } from './publish-outbox.use-case';

const aMessage = () => ({
  routingKey: 'cmd.video.process',
  body: processVideoCommand(aVideo(), 'grace@example.com', new Date()),
  headers: {},
});

function setup({ batchSize = 10, messages = 3 } = {}) {
  const outbox = new InMemoryOutbox();
  outbox.pending = Array.from({ length: messages }, aMessage);
  const publisher = new FakeMessagePublisher();
  const useCase = new PublishOutboxUseCase(outbox, publisher, batchSize);
  return { outbox, publisher, useCase, messages: outbox.pending };
}

describe('PublishOutboxUseCase', () => {
  test('publishes the pending messages', async () => {
    const { outbox, publisher, useCase, messages } = setup();

    expect(await useCase.execute()).toEqual({ published: 3, errors: [] });

    expect(publisher.published).toEqual(messages);
    expect(outbox.pending).toEqual([]);
  });

  test('takes one batch at a time', async () => {
    const { outbox, useCase } = setup({ batchSize: 2 });

    expect(await useCase.execute()).toEqual({ published: 2, errors: [] });

    expect(outbox.pending).toHaveLength(1);
  });

  test('keeps pending only what the broker did not confirm', async () => {
    const { outbox, publisher, useCase, messages } = setup();
    publisher.refused.add(messages[1]!);

    expect(await useCase.execute()).toEqual({
      published: 2,
      errors: [new Error('nacked')],
    });

    expect(outbox.pending).toEqual([messages[1]!]);
  });
});
