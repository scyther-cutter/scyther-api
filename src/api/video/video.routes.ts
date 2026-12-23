import Elysia from 'elysia';
import { completeUploadRoute } from './complete-upload/complete-upload.route';
import { createVideoRoute } from './create-video/create-video.route';
import { downloadVideoRoute } from './download-video/download-video.route';
import { getThumbnailRoute } from './get-thumbnail/get-thumbnail.route';
import { getVideoRoute } from './get-video/get-video.route';
import { listVideosRoute } from './list-videos/list-videos.route';

export const videoRoutes = () => {
  const app = new Elysia();

  app.use(createVideoRoute());
  app.use(completeUploadRoute());
  app.use(listVideosRoute());
  app.use(getVideoRoute());
  app.use(downloadVideoRoute());
  app.use(getThumbnailRoute());

  return app;
};
