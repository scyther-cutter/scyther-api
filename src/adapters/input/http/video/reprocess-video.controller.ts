import type {
  ReprocessVideoInput,
  ReprocessVideoUseCase,
} from '@/application/use-cases/video/reprocess-video.use-case';
import { HttpStatus } from '@/libs/http';
import logger from '@lucas-pmelo/logger';
import { status } from 'elysia';
import { VideoPresenter } from './presenters/video.presenter';

export class ReprocessVideoController {
  constructor(private readonly reprocessVideoUseCase: ReprocessVideoUseCase) {}

  async reprocess(
    userId: string,
    videoId: string,
    body: Pick<ReprocessVideoInput, 'fps' | 'frameFormat'>,
  ) {
    const video = await this.reprocessVideoUseCase.execute({
      userId,
      videoId,
      fps: body.fps,
      frameFormat: body.frameFormat,
    });

    logger.info({
      message: 'Video reprocessing requested',
      userId,
      videoId,
      fps: video.fps,
      frameFormat: video.frameFormat,
      reprocessCount: video.reprocessCount,
    });

    return status(HttpStatus.ACCEPTED, VideoPresenter.toHttp(video));
  }
}
