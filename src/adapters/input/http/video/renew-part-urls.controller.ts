import type {
  RenewPartUrlsInput,
  RenewPartUrlsUseCase,
} from '@/application/use-cases/video/renew-part-urls.use-case';
import { HttpStatus } from '@/libs/http';
import logger from '@lucas-pmelo/logger';
import { status } from 'elysia';
import { PresignedUploadPresenter } from './presenters/presigned-upload.presenter';

export class RenewPartUrlsController {
  constructor(private readonly renewPartUrlsUseCase: RenewPartUrlsUseCase) {}

  async renew(
    userId: string,
    videoId: string,
    body: Pick<RenewPartUrlsInput, 'partNumbers'>,
  ) {
    const upload = await this.renewPartUrlsUseCase.execute({
      userId,
      videoId,
      partNumbers: body.partNumbers,
    });

    logger.info({
      message: 'Part URLs renewed',
      userId,
      videoId,
      partCount: body.partNumbers.length,
    });

    return status(HttpStatus.OK, PresignedUploadPresenter.toHttp(upload));
  }
}
