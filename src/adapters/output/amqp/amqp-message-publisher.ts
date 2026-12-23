import type {
  MessagePublisher,
  OutgoingMessage,
} from '@/application/ports/message-publisher';
import amqp, { type ChannelModel, type ConfirmChannel } from 'amqplib';

const exchange = 'scyther.events';

type Session = {
  connection: ChannelModel;
  channel: ConfirmChannel;
  unroutable: Set<string>;
};

export type AmqpMessagePublisherOptions = {
  url: string;
  timeoutMs: number;
};

export class AmqpMessagePublisher implements MessagePublisher {
  private session?: Promise<Session>;

  constructor(private readonly options: AmqpMessagePublisherOptions) {}

  async publish(message: OutgoingMessage): Promise<void> {
    const session = this.currentSession();
    const { promise: expired, reject } = Promise.withResolvers<never>();
    const timer = setTimeout(() => {
      this.discard(session);
      reject(
        new Error(`Message ${message.body.messageId} not confirmed in time`),
      );
    }, this.options.timeoutMs);

    try {
      await Promise.race([
        session.then((opened) => this.send(opened, message)),
        expired,
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  async close(): Promise<void> {
    const session = await this.session?.catch(() => undefined);
    this.session = undefined;
    await session?.connection.close();
  }

  private currentSession(): Promise<Session> {
    if (!this.session) {
      const opening = this.open(() => this.forget(opening));
      this.session = opening;
      opening.catch(() => this.forget(opening));
    }
    return this.session;
  }

  private forget(session: Promise<Session>) {
    if (this.session === session) this.session = undefined;
  }

  private discard(session: Promise<Session>) {
    this.forget(session);
    session.then(({ connection }) => connection.close()).catch(() => {});
  }

  private async open(onClose: () => void): Promise<Session> {
    const connection = await amqp.connect(this.options.url, {
      timeout: this.options.timeoutMs,
    });
    connection.on('error', () => {});
    connection.on('close', onClose);

    const channel = await connection.createConfirmChannel();
    const unroutable = new Set<string>();
    channel.on('error', () => {});
    channel.on('close', () => {
      onClose();
      connection.close().catch(() => {});
    });
    channel.on('return', ({ properties }) => {
      unroutable.add(properties.messageId);
    });

    return { connection, channel, unroutable };
  }

  private send(
    { channel, unroutable }: Session,
    { routingKey, body, headers }: OutgoingMessage,
  ): Promise<void> {
    const { messageId, type, correlationId } = body;

    return new Promise((resolve, reject) => {
      channel.publish(
        exchange,
        routingKey,
        Buffer.from(JSON.stringify(body)),
        {
          contentType: 'application/json',
          persistent: true,
          mandatory: true,
          messageId,
          type,
          correlationId,
          headers,
        },
        (error) => {
          if (error) return reject(error);
          if (unroutable.delete(messageId)) {
            return reject(new Error(`No queue is bound to ${routingKey}`));
          }
          resolve();
        },
      );
    });
  }
}
