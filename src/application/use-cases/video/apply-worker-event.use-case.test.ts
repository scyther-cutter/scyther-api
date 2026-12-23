import { describe, expect, test } from 'bun:test';
import type { Video } from '@/domain/video/entities/video';
import type { WorkerEvent } from '@/domain/video/messages/worker-event';
import {
  aVideo,
  FakeStatusPublisher,
  InMemoryVideoRepository,
} from '../../../../test/support/fakes';
import { ApplyWorkerEventUseCase } from './apply-worker-event.use-case';

const queuedAt = new Date('2026-12-12T12:00:00Z');
const occurredAt = new Date('2026-12-12T12:05:00Z');
const videoId = aVideo().id;

const started: WorkerEvent = {
  messageId: 'started',
  type: 'evt.video.processing-started',
  occurredAt,
  payload: { videoId },
};
const result = {
  frameCount: 312,
  durationSeconds: 312.4,
  zipKey: 'outputs/user/video/frames.zip',
  zipSizeBytes: 50_331_648,
  thumbnailKey: 'outputs/user/video/thumb.jpg',
};
const completed: WorkerEvent = {
  messageId: 'completed',
  type: 'evt.video.completed',
  occurredAt,
  payload: { videoId, ...result },
};
const problem = {
  errorCode: 'INVALID_MEDIA',
  errorMessage: 'O arquivo enviado não é um vídeo válido.',
};
const failed: WorkerEvent = {
  messageId: 'failed',
  type: 'evt.video.failed',
  occurredAt,
  payload: { videoId, ...problem },
};

function setup(overrides: Partial<Video> = {}) {
  const videos = new InMemoryVideoRepository();
  const video = aVideo({ status: 'QUEUED', queuedAt, ...overrides });
  videos.videos.push(video);
  const statuses = new FakeStatusPublisher();
  const useCase = new ApplyWorkerEventUseCase(videos, statuses);
  return { statuses, useCase, video, videos };
}

describe('ApplyWorkerEventUseCase', () => {
  test.each([
    [started, { status: 'PROCESSING', startedAt: occurredAt }],
    [completed, { status: 'COMPLETED', completedAt: occurredAt, ...result }],
    [failed, { status: 'FAILED', ...problem }],
  ] as const)(
    'applies $type and announces the new status',
    async (event, changes) => {
      const { statuses, useCase, video, videos } = setup();
      const expected = { ...video, ...changes };

      expect(await useCase.execute(event)).toEqual({
        outcome: 'applied',
        video: expected,
      });

      expect(videos.videos).toEqual([expected]);
      expect(statuses.published).toEqual([expected]);
    },
  );

  test('ignores a repeated message', async () => {
    const { statuses, useCase } = setup();
    await useCase.execute(started);

    expect(await useCase.execute(started)).toEqual({ outcome: 'duplicate' });

    expect(statuses.published).toHaveLength(1);
  });

  test.each([
    ['STALE_EVENT', { queuedAt: new Date('2026-12-12T12:05:01Z') }],
    ['INVALID_TRANSITION', { status: 'COMPLETED' }],
    ['VIDEO_NOT_FOUND', { id: 'another-video' }],
  ] as const)('discards the event with %s', async (reason, overrides) => {
    const { statuses, useCase, video, videos } = setup(overrides);

    expect(await useCase.execute(started)).toEqual({
      outcome: 'discarded',
      reason,
    });

    expect(videos.videos).toEqual([video]);
    expect(statuses.published).toEqual([]);
  });
});
