import { describe, expect, test } from 'bun:test';
import {
  aVideo,
  FakeObjectStorage,
  FakeStatusPublisher,
  fixedClock,
  InMemoryVideoRepository,
} from '../../../../test/support/fakes';
import { AbandonStaleUploadsUseCase } from './abandon-stale-uploads.use-case';

const hourMs = 3_600_000;
const longAgo = new Date('2026-12-11T11:59:59Z');

const setup = (batchSize = 100) => {
  const videos = new InMemoryVideoRepository();
  const storage = new FakeObjectStorage();
  const statuses = new FakeStatusPublisher();
  const useCase = new AbandonStaleUploadsUseCase(
    videos,
    storage,
    statuses,
    fixedClock('2026-12-12T12:00:00Z'),
    { abandonAfterMs: 24 * hourMs, batchSize },
  );
  return { statuses, storage, useCase, videos };
};

describe('AbandonStaleUploadsUseCase', () => {
  test('abandons the upload, discards its parts and announces it', async () => {
    const { statuses, storage, useCase, videos } = setup();
    videos.videos.push(aVideo({ createdAt: longAgo }));

    expect(await useCase.execute()).toEqual({ affected: 1, errors: [] });

    expect(videos.videos).toMatchObject([{ status: 'ABANDONED' }]);
    expect(storage.aborted).toEqual([
      { key: 'uploads/user/video/source', uploadId: 'upload-1' },
    ]);
    expect(statuses.published).toEqual(videos.videos);
  });

  test('leaves alone uploads with exactly 24 h', async () => {
    const { storage, useCase, videos } = setup();
    videos.videos.push(aVideo({ createdAt: new Date('2026-12-11T12:00:00Z') }));

    expect(await useCase.execute()).toEqual({ affected: 0, errors: [] });

    expect(videos.videos).toMatchObject([{ status: 'PENDING_UPLOAD' }]);
    expect(storage.aborted).toEqual([]);
  });

  test('keeps the upload pending when S3 fails, to try again later, and goes on with the others', async () => {
    const { storage, useCase, videos } = setup();
    const unreachable = new Error('S3 is down');
    storage.abortFailures.set('upload-1', unreachable);
    videos.videos.push(
      aVideo({ createdAt: longAgo }),
      aVideo({ id: 'other', uploadId: 'upload-2', createdAt: longAgo }),
    );

    expect(await useCase.execute()).toEqual({
      affected: 1,
      errors: [unreachable],
    });

    expect(videos.videos).toMatchObject([
      { status: 'PENDING_UPLOAD' },
      { status: 'ABANDONED' },
    ]);
  });

  test('announces nothing when the upload was confirmed in the meantime', async () => {
    const { statuses, storage, useCase, videos } = setup();
    videos.videos.push(aVideo({ createdAt: longAgo }));
    storage.abortMultipartUpload = async () => {
      videos.videos[0] = aVideo({ status: 'QUEUED' });
    };

    expect(await useCase.execute()).toEqual({ affected: 0, errors: [] });

    expect(videos.videos).toMatchObject([{ status: 'QUEUED' }]);
    expect(statuses.published).toEqual([]);
  });

  test('takes the oldest uploads first, up to the batch size', async () => {
    const { useCase, videos } = setup(1);
    videos.videos.push(
      aVideo({ id: 'newer', createdAt: longAgo }),
      aVideo({ id: 'older', createdAt: new Date('2026-12-01T00:00:00Z') }),
    );

    await useCase.execute();

    expect(videos.videos).toMatchObject([
      { id: 'newer', status: 'PENDING_UPLOAD' },
      { id: 'older', status: 'ABANDONED' },
    ]);
  });
});
