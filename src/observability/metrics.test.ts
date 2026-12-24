import { expect, spyOn, test } from 'bun:test';
import logger from '@lucas-pmelo/logger';
import { metrics, type MetricsSources } from './metrics';
import { queuedVideos } from './video-metrics';

const unavailable = async () => {
  throw new Error('connection refused');
};

const exposedBy = async (sources: Partial<MetricsSources>) => {
  const response = await metrics({
    countPendingMessages: async () => 0,
    oldestPendingSeconds: async () => 0,
    ...sources,
  }).handle(new Request('http://localhost/metrics'));
  return response.text();
};

test('exposes the pending messages of the outbox', async () => {
  expect(await exposedBy({ countPendingMessages: async () => 7 })).toContain(
    '\nscyther_api_outbox_pending_messages 7\n',
  );
});

test('exposes the age of the oldest pending message of the outbox', async () => {
  expect(await exposedBy({ oldestPendingSeconds: async () => 12.5 })).toContain(
    '\nscyther_api_outbox_oldest_pending_seconds 12.5\n',
  );
});

test('exposes the requested videos before the first request', async () => {
  queuedVideos.reset();

  expect(await exposedBy({})).toContain(
    '\nscyther_api_videos_queued_total 0\n',
  );
});

test('still exposes the other metrics when the outbox cannot be read', async () => {
  const warn = spyOn(logger, 'warn').mockImplementation(() => {});
  try {
    const exposed = await exposedBy({
      countPendingMessages: unavailable,
      oldestPendingSeconds: unavailable,
    });

    expect(exposed).toMatch(/^scyther_api_outbox_pending_messages nan$/im);
    expect(exposed).toMatch(
      /^scyther_api_outbox_oldest_pending_seconds nan$/im,
    );
    expect(exposed).toContain('process_cpu_user_seconds_total');
    expect(warn).toHaveBeenCalledTimes(2);
  } finally {
    warn.mockRestore();
  }
});
