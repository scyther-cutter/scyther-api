import { waitFor } from './wait-for';

export type ReceivedEvent = { event: string; id: string; data: unknown };

export function readEvents(response: Response) {
  const events: ReceivedEvent[] = [];
  const comments: string[] = [];
  const reader = response.body!.getReader();
  let ended = false;

  const receive = (block: string) => {
    if (block.startsWith(':')) {
      comments.push(block.slice(1).trim());
      return;
    }
    const fields = Object.fromEntries(
      block.split('\n').map((line) => {
        const separator = line.indexOf(': ');
        return [line.slice(0, separator), line.slice(separator + 2)];
      }),
    );
    events.push({
      event: fields.event!,
      id: fields.id!,
      data: JSON.parse(fields.data!),
    });
  };

  const finished = (async () => {
    const decoder = new TextDecoder();
    let pending = '';
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      const blocks = (pending + decoder.decode(value, { stream: true })).split(
        '\n\n',
      );
      pending = blocks.pop()!;
      blocks.forEach(receive);
    }
    ended = true;
  })().catch(() => {
    ended = true;
  });

  return {
    events,
    comments,
    finished,
    ended: () => ended,
    next: (expected: Record<string, unknown>, timeoutMs?: number) =>
      waitFor(
        async () =>
          events.find((event) => Bun.deepMatch(expected, event)) ?? false,
        timeoutMs,
      ),
    close: () => reader.cancel(),
  };
}
