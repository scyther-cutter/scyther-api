import type { DeleteVideoUseCase } from '@/application/use-cases/video/delete-video.use-case';
import { HttpStatus } from '@/libs/http';
import logger from '@lucas-pmelo/logger';
import { status } from 'elysia';

export class DeleteVideoController {
  constructor(private readonly deleteVideoUseCase: DeleteVideoUseCase) {}

  async delete(userId: string, videoId: string) {
    await this.deleteVideoUseCase.execute({ userId, videoId });

    logger.info({ message: 'Video deleted', userId, videoId });

    return status(HttpStatus.NO_CONTENT, undefined);
  }
}
