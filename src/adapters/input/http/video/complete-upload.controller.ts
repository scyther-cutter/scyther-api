import type {
  CompleteUploadInput,
  CompleteUploadUseCase,
} from '@/application/use-cases/video/complete-upload.use-case';
import { HttpStatus } from '@/libs/http';
import logger from '@lucas-pmelo/logger';
import { status } from 'elysia';
import { VideoPresenter } from './presenters/video.presenter';

export class CompleteUploadController {
  constructor(private readonly completeUploadUseCase: CompleteUploadUseCase) {}

  async complete(
    userId: string,
    videoId: string,
    body: Pick<CompleteUploadInput, 'parts'>,
  ) {
    const video = await this.completeUploadUseCase.execute({
      userId,
      videoId,
      parts: body.parts,
    });

    logger.info({
      message: 'Upload confirmed',
      userId,
      videoId,
      status: video.status,
    });

    return status(HttpStatus.OK, VideoPresenter.toHttp(video));
  }
}
