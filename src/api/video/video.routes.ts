import Elysia from 'elysia';
import { completeUploadRoute } from './complete-upload/complete-upload.route';
import { createVideoRoute } from './create-video/create-video.route';
import { deleteVideoRoute } from './delete-video/delete-video.route';
import { downloadVideoRoute } from './download-video/download-video.route';
import { getThumbnailRoute } from './get-thumbnail/get-thumbnail.route';
import { getVideoRoute } from './get-video/get-video.route';
import { listVideosRoute } from './list-videos/list-videos.route';
import { renewPartUrlsRoute } from './renew-part-urls/renew-part-urls.route';
import { reprocessVideoRoute } from './reprocess-video/reprocess-video.route';
import { streamVideoEventsRoute } from './stream-video-events/stream-video-events.route';

export const videoRoutes = () => {
  const app = new Elysia();

  app.use(createVideoRoute());
  app.use(renewPartUrlsRoute());
  app.use(completeUploadRoute());
  app.use(listVideosRoute());
  app.use(streamVideoEventsRoute());
  app.use(getVideoRoute());
  app.use(downloadVideoRoute());
  app.use(getThumbnailRoute());
  app.use(reprocessVideoRoute());
  app.use(deleteVideoRoute());

  return app;
};
