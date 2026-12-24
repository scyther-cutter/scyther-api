import { describe, expect, test } from 'bun:test';
import {
  FakeObjectStorage,
  fixedClock,
  InMemoryVideoRepository,
} from '../../../../test/support/fakes';
import { CreateVideoUseCase } from './create-video.use-case';

const setup = () => {
  const videos = new InMemoryVideoRepository();
  const storage = new FakeObjectStorage();
  const useCase = new CreateVideoUseCase(
    videos,
    storage,
    fixedClock('2026-12-12T12:00:00Z'),
    { maxVideoBytes: 100, partSize: 10 },
  );
  return { storage, useCase, videos };
};

const input = {
  userId: 'user-1',
  filename: '../holiday.mp4',
  sizeBytes: 25,
  contentType: 'video/mp4',
};

describe('CreateVideoUseCase', () => {
  test('stores the video with its upload id and the default options', async () => {
    const { storage, useCase, videos } = setup();

    const { video } = await useCase.execute(input);

    expect(video).toEqual({
      id: expect.any(String),
      userId: 'user-1',
      originalFilename: '../holiday.mp4',
      contentType: 'video/mp4',
      sizeBytes: 25,
      fps: 1,
      frameFormat: 'JPEG',
      status: 'PENDING_UPLOAD',
      sourceKey: `uploads/user-1/${video.id}/source`,
      uploadId: 'upload-1',
      reprocessCount: 0,
      createdAt: new Date('2026-12-12T12:00:00Z'),
    });
    expect(videos.videos).toEqual([video]);
    expect(storage.started).toEqual([
      { key: video.sourceKey, contentType: 'video/mp4' },
    ]);
  });

  test('keeps the requested fps and frame format', async () => {
    const { useCase } = setup();

    const { video } = await useCase.execute({
      ...input,
      fps: 2.5,
      frameFormat: 'PNG',
    });

    expect(video).toMatchObject({ fps: 2.5, frameFormat: 'PNG' });
  });

  test.each([
    [1, 1],
    [10, 1],
    [11, 2],
    [25, 3],
    [100, 10],
  ])('splits %i bytes into %i parts of 10', async (sizeBytes, partCount) => {
    const { useCase } = setup();

    const { upload } = await useCase.execute({ ...input, sizeBytes });

    expect(upload.partSize).toBe(10);
    expect(upload.parts).toHaveLength(partCount);
  });

  test.each([
    ['TOO_LARGE', { sizeBytes: 101 }],
    ['VALIDATION_ERROR', { filename: '' }],
  ])('refuses with %s before starting an upload', async (code, override) => {
    const { storage, useCase, videos } = setup();

    await expect(
      useCase.execute({ ...input, ...override }),
    ).rejects.toMatchObject({ code });
    expect(storage.started).toEqual([]);
    expect(videos.videos).toEqual([]);
  });
});
