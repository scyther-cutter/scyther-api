import Elysia from 'elysia';
import { completeUploadRoute } from './complete-upload/complete-upload.route';
import { createVideoRoute } from './create-video/create-video.route';

export const videoRoutes = () => {
  const app = new Elysia();

  app.use(createVideoRoute());
  app.use(completeUploadRoute());

  return app;
};
