import type { GetVideoUseCase } from '@/application/use-cases/video/get-video.use-case';
import { HttpStatus } from '@/libs/http';
import { status } from 'elysia';
import { VideoDetailPresenter } from './presenters/video-detail.presenter';

export class GetVideoController {
  constructor(private readonly getVideoUseCase: GetVideoUseCase) {}

  async get(userId: string, videoId: string) {
    const detail = await this.getVideoUseCase.execute({ userId, videoId });

    return status(HttpStatus.OK, VideoDetailPresenter.toHttp(detail));
  }
}
