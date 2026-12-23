import type { MessagePublisher } from '@/application/ports/message-publisher';
import type { Outbox } from '@/application/ports/outbox';

export type PublishOutboxResult = {
  published: number;
  errors: unknown[];
};

export class PublishOutboxUseCase {
  constructor(
    private readonly outbox: Outbox,
    private readonly publisher: MessagePublisher,
    private readonly batchSize: number,
  ) {}

  async execute(): Promise<PublishOutboxResult> {
    const result: PublishOutboxResult = { published: 0, errors: [] };

    await this.outbox.publishPending(this.batchSize, async (messages) => {
      const outcomes = await Promise.allSettled(
        messages.map((message) => this.publisher.publish(message)),
      );
      const confirmed = messages.filter(
        (_, index) => outcomes[index]?.status === 'fulfilled',
      );
      result.published = confirmed.length;
      result.errors = outcomes.flatMap((outcome) =>
        outcome.status === 'rejected' ? [outcome.reason] : [],
      );
      return confirmed;
    });

    return result;
  }
}
