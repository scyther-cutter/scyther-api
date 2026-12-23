import type {
  ListVideosInput,
  ListVideosUseCase,
} from '@/application/use-cases/video/list-videos.use-case';
import { HttpStatus } from '@/libs/http';
import { status } from 'elysia';
import { VideoPagePresenter } from './presenters/video-page.presenter';

export class ListVideosController {
  constructor(private readonly listVideosUseCase: ListVideosUseCase) {}

  async list(userId: string, query: Omit<ListVideosInput, 'userId'>) {
    const page = await this.listVideosUseCase.execute({ ...query, userId });

    return status(HttpStatus.OK, VideoPagePresenter.toHttp(page));
  }
}
