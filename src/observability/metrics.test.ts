import { expect, spyOn, test } from 'bun:test';
import logger from '@lucas-pmelo/logger';
import { metrics } from './metrics';

const exposedBy = async (countPendingMessages: () => Promise<number>) => {
  const response = await metrics({ countPendingMessages }).handle(
    new Request('http://localhost/metrics'),
  );
  return response.text();
};

test('exposes the pending messages of the outbox', async () => {
  expect(await exposedBy(async () => 7)).toContain(
    '\nscyther_api_outbox_pending_messages 7\n',
  );
});

test('still exposes the other metrics when the outbox cannot be counted', async () => {
  const warn = spyOn(logger, 'warn').mockImplementation(() => {});
  try {
    const exposed = await exposedBy(async () => {
      throw new Error('connection refused');
    });

    expect(exposed).toMatch(/^scyther_api_outbox_pending_messages nan$/im);
    expect(exposed).toContain('process_cpu_user_seconds_total');
    expect(warn).toHaveBeenCalled();
  } finally {
    warn.mockRestore();
  }
});
