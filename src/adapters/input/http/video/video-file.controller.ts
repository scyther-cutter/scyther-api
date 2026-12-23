import type {
  GetVideoFileUrlUseCase,
  VideoFile,
} from '@/application/use-cases/video/get-video-file-url.use-case';
import { HttpStatus } from '@/libs/http';
import { status } from 'elysia';

export class VideoFileController {
  constructor(
    private readonly getVideoFileUrlUseCase: GetVideoFileUrlUseCase,
    private readonly file: VideoFile,
  ) {}

  async redirect(
    userId: string,
    videoId: string,
    headers: { location?: string },
  ) {
    headers.location = await this.getVideoFileUrlUseCase.execute({
      userId,
      videoId,
      file: this.file,
    });

    return status(HttpStatus.FOUND, '');
  }
}
