import { expect, test } from 'bun:test';
import { GetVideoFileUrlUseCase } from '@/application/use-cases/video/get-video-file-url.use-case';
import {
  aVideo,
  FakeObjectStorage,
  fixedClock,
  InMemoryVideoRepository,
} from '@test/support/fakes';
import { VideoFileController } from './video-file.controller';

test.each([
  ['zip', 'https://s3.test/frames.zip?expires=300&name=holiday.zip'],
  ['thumbnail', 'https://s3.test/thumb.jpg?expires=300'],
] as const)(
  'VideoFileController answers 302 to the %s, without a body',
  async (file, url) => {
    const video = aVideo({
      status: 'COMPLETED',
      zipKey: 'frames.zip',
      thumbnailKey: 'thumb.jpg',
    });
    const videos = new InMemoryVideoRepository();
    videos.videos.push(video);
    const controller = new VideoFileController(
      new GetVideoFileUrlUseCase(videos, new FakeObjectStorage(), fixedClock()),
      file,
    );
    const headers: { location?: string } = {};

    const response = await controller.redirect(video.userId, video.id, headers);

    expect(response.code).toBe(302);
    expect(response.response).toBe('');
    expect(headers.location).toBe(url);
  },
);
