import { describe, expect, test } from 'bun:test';
import {
  aVideo,
  FakeStatusPublisher,
  fixedClock,
  InMemoryVideoRepository,
} from '../../../../test/support/fakes';
import { ExpireVideosUseCase } from './expire-videos.use-case';

const now = '2026-12-12T12:00:00Z';

const setup = () => {
  const videos = new InMemoryVideoRepository();
  const statuses = new FakeStatusPublisher();
  const useCase = new ExpireVideosUseCase(videos, statuses, fixedClock(now), {
    batchSize: 100,
  });
  return { statuses, useCase, videos };
};

describe('ExpireVideosUseCase', () => {
  test.each(['COMPLETED', 'FAILED'] as const)(
    'expires and announces a %s video as soon as it reaches its expiration',
    async (status) => {
      const { statuses, useCase, videos } = setup();
      videos.videos.push(aVideo({ status, expiresAt: new Date(now) }));

      expect(await useCase.execute()).toEqual({ affected: 1, errors: [] });

      expect(videos.videos).toMatchObject([{ status: 'EXPIRED' }]);
      expect(statuses.published).toEqual(videos.videos);
    },
  );

  test.each([
    ['before its expiration', new Date('2026-12-12T12:00:01Z')],
    ['without an expiration', undefined],
  ])('keeps a video %s', async (_, expiresAt) => {
    const { statuses, useCase, videos } = setup();
    videos.videos.push(aVideo({ status: 'FAILED', expiresAt }));

    expect(await useCase.execute()).toEqual({ affected: 0, errors: [] });

    expect(videos.videos).toMatchObject([{ status: 'FAILED' }]);
    expect(statuses.published).toEqual([]);
  });

  test('announces nothing when the video was reprocessed in the meantime', async () => {
    const { statuses, useCase, videos } = setup();
    const expired = aVideo({ status: 'FAILED', expiresAt: new Date(now) });
    videos.videos.push({ ...expired, status: 'QUEUED' });
    videos.listExpired = async () => [expired];

    expect(await useCase.execute()).toEqual({ affected: 0, errors: [] });

    expect(videos.videos).toMatchObject([{ status: 'QUEUED' }]);
    expect(statuses.published).toEqual([]);
  });
});
