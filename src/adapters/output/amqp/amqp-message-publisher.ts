import type {
  MessagePublisher,
  OutgoingMessage,
} from '@/application/ports/message-publisher';
import logger from '@lucas-pmelo/logger';
import amqp, { type ChannelModel, type ConfirmChannel } from 'amqplib';

const exchange = 'scyther.events';

type Session = {
  blocked: boolean;
  connection: ChannelModel;
  channel: ConfirmChannel;
  unroutable: Set<string>;
};

export type AmqpMessagePublisherOptions = {
  url: string;
  timeoutMs: number;
};

const logAmqpError = (error: Error) =>
  logger.warn({ message: 'RabbitMQ connection failed', error: String(error) });

export class AmqpMessagePublisher implements MessagePublisher {
  private session?: Promise<Session>;

  constructor(private readonly options: AmqpMessagePublisherOptions) {}

  async publish(message: OutgoingMessage): Promise<void> {
    const session = this.currentSession();
    const { promise: expired, reject } = Promise.withResolvers<never>();
    const timer = setTimeout(() => {
      void this.discardUnlessBlocked(session);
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
    const closing = this.session
      ?.then(({ connection }) => connection.close())
      .catch(() => {});
    this.session = undefined;
    await Promise.race([closing, Bun.sleep(this.options.timeoutMs)]);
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

  private async discardUnlessBlocked(session: Promise<Session>) {
    const opened = await Promise.race([session, undefined]).catch(
      () => undefined,
    );
    if (opened?.blocked) return;
    this.forget(session);
    session.then(({ connection }) => connection.close()).catch(() => {});
  }

  private async open(onClose: () => void): Promise<Session> {
    const connection = await amqp.connect(this.options.url, {
      timeout: this.options.timeoutMs,
    });
    connection.on('error', logAmqpError);
    connection.on('close', onClose);

    const channel = await connection.createConfirmChannel();
    const session: Session = {
      blocked: false,
      connection,
      channel,
      unroutable: new Set(),
    };
    connection.on('blocked', () => {
      session.blocked = true;
    });
    connection.on('unblocked', () => {
      session.blocked = false;
    });
    channel.on('error', logAmqpError);
    channel.on('close', () => {
      onClose();
      connection.close().catch(() => {});
    });
    channel.on('return', ({ properties }) => {
      session.unroutable.add(properties.messageId);
    });

    return session;
  }

  private send(
    { blocked, channel, unroutable }: Session,
    { routingKey, body, headers }: OutgoingMessage,
  ): Promise<void> {
    if (blocked) {
      return Promise.reject(new Error('RabbitMQ is blocking publishers'));
    }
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
