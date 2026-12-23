import type {
  CreateVideoInput,
  CreateVideoUseCase,
} from '@/application/use-cases/video/create-video.use-case';
import { HttpStatus } from '@/libs/http';
import logger from '@lucas-pmelo/logger';
import { status } from 'elysia';
import { VideoPresenter } from './presenters/video.presenter';

export class CreateVideoController {
  constructor(private readonly createVideoUseCase: CreateVideoUseCase) {}

  async create(userId: string, body: Omit<CreateVideoInput, 'userId'>) {
    const { video, upload } = await this.createVideoUseCase.execute({
      ...body,
      userId,
    });

    logger.info({ message: 'Video created', userId, videoId: video.id });

    return status(HttpStatus.CREATED, {
      video: VideoPresenter.toHttp(video),
      upload,
    });
  }
}
