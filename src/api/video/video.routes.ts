import Elysia from 'elysia';
import { createVideoRoute } from './create-video/create-video.route';

export const videoRoutes = () => {
  const app = new Elysia();

  app.use(createVideoRoute());

  return app;
};
