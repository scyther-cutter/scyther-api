import { withDeadline } from '@/libs/async/with-deadline';
import logger from '@lucas-pmelo/logger';
import type { RedisClient } from 'bun';

export type ChannelListener = {
  subscribed(): void;
  received(message: string): void;
};

export type RedisSubscriberOptions = {
  connect: () => RedisClient;
  timeoutMs: number;
  reconnectDelayMs: number;
  pingIntervalMs: number;
};

export class RedisSubscriber {
  private readonly listeners = new Map<string, Set<ChannelListener>>();
  private readonly confirmed = new Set<string>();
  private client?: RedisClient;
  private pingTimer?: Timer;
  private pingDue = false;
  private synchronizing = false;
  private closed = false;

  constructor(private readonly options: RedisSubscriberOptions) {}

  listen(channel: string, listener: ChannelListener): () => void {
    const listeners = this.listeners.get(channel) ?? new Set();
    this.listeners.set(channel, listeners.add(listener));

    if (this.confirmed.has(channel)) {
      queueMicrotask(() => {
        if (listeners.has(listener)) listener.subscribed();
      });
    }
    void this.synchronize();

    return () => {
      listeners.delete(listener);
      if (listeners.size === 0 && this.listeners.get(channel) === listeners) {
        this.listeners.delete(channel);
      }
      void this.synchronize();
    };
  }

  close(): void {
    this.closed = true;
    this.listeners.clear();
    this.disconnect();
  }

  private async synchronize(): Promise<void> {
    if (this.synchronizing) return;
    this.synchronizing = true;

    while (!this.closed && this.isOutdated()) {
      try {
        await withDeadline(
          this.options.timeoutMs,
          'Redis did not answer in time',
          () => this.applyChanges(),
        );
      } catch (error) {
        logger.warn({
          message: 'Redis subscriptions not updated',
          error: String(error),
        });
        this.disconnect();
        await Bun.sleep(this.options.reconnectDelayMs);
      }
    }
    this.synchronizing = false;
  }

  private isOutdated(): boolean {
    return (
      this.pingDue || this.missing().length > 0 || this.unused().length > 0
    );
  }

  private missing(): string[] {
    return [...this.listeners.keys()].filter(
      (channel) => !this.confirmed.has(channel),
    );
  }

  private unused(): string[] {
    return [...this.confirmed].filter(
      (channel) => !this.listeners.has(channel),
    );
  }

  private async applyChanges(): Promise<void> {
    const client = (this.client ??= this.connect());

    const missing = this.missing();
    if (missing.length > 0) {
      await client.subscribe(missing, (message, channel) =>
        this.dispatch(channel, message),
      );
      if (this.client !== client) return;
      for (const channel of missing) this.confirm(channel);
    }

    const unused = this.unused();
    if (unused.length > 0) {
      for (const channel of unused) this.confirmed.delete(channel);
      await client.unsubscribe(unused);
    }

    if (this.pingDue) {
      await client.send('PING', []);
      this.pingDue = false;
    }
  }

  private connect(): RedisClient {
    const client = this.options.connect();
    client.onclose = () => {
      if (this.client !== client) return;
      this.forgetConnection();
      void this.synchronize();
    };
    this.pingTimer = setInterval(() => {
      this.pingDue = true;
      void this.synchronize();
    }, this.options.pingIntervalMs);
    return client;
  }

  private disconnect(): void {
    const { client } = this;
    this.forgetConnection();
    client?.close();
  }

  private forgetConnection(): void {
    this.client = undefined;
    clearInterval(this.pingTimer);
    this.pingDue = false;
    this.confirmed.clear();
  }

  private confirm(channel: string): void {
    this.confirmed.add(channel);
    for (const listener of this.listeners.get(channel) ?? []) {
      listener.subscribed();
    }
  }

  private dispatch(channel: string, message: string): void {
    for (const listener of this.listeners.get(channel) ?? []) {
      listener.received(message);
    }
  }
}
