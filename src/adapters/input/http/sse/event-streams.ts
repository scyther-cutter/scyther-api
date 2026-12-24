export type EventStream = {
  send(event: string, data: unknown): void;
  close(): void;
};

export type EventProducer = (stream: EventStream) => () => void;

export type EventStreamsOptions = {
  heartbeatMs: number;
  connections: { inc(): void; dec(): void };
};

const headers = {
  'content-type': 'text/event-stream',
  'cache-control': 'no-cache',
  'x-accel-buffering': 'no',
};

export class EventStreams {
  private readonly closers = new Set<() => void>();
  private closed = false;

  constructor(private readonly options: EventStreamsOptions) {}

  open(producer: EventProducer): Response {
    let release = () => {};
    const body = new ReadableStream<Uint8Array>({
      start: (controller) => {
        release = this.connect(controller, producer);
      },
      cancel: () => release(),
    });

    return new Response(body, { headers });
  }

  close(): void {
    this.closed = true;
    for (const close of this.closers) close();
  }

  private connect(
    controller: ReadableStreamDefaultController<Uint8Array>,
    producer: EventProducer,
  ): () => void {
    const { heartbeatMs, connections } = this.options;
    const encoder = new TextEncoder();
    let open = true;
    let stopProducer = () => {};

    const write = (text: string) => {
      if (open) controller.enqueue(encoder.encode(`${text}\n\n`));
    };
    const heartbeat = setInterval(() => write(': heartbeat'), heartbeatMs);
    const release = () => {
      if (!open) return;
      open = false;
      clearInterval(heartbeat);
      this.closers.delete(close);
      connections.dec();
      stopProducer();
    };
    const close = () => {
      if (!open) return;
      release();
      controller.close();
    };

    connections.inc();
    this.closers.add(close);
    write(': connected');
    stopProducer = producer({
      send: (event, data) =>
        write(
          `event: ${event}\nid: ${Bun.randomUUIDv7()}\ndata: ${JSON.stringify(data)}`,
        ),
      close,
    });

    if (this.closed) close();

    return release;
  }
}
