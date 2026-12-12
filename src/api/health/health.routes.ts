import { checkDatabase } from '@/container';
import Elysia from 'elysia';
import { livenessRoute } from './liveness.route';
import { readinessRoute } from './readiness.route';

export const healthRoutes = () => {
  const app = new Elysia();

  app.use(livenessRoute());
  app.use(readinessRoute(checkDatabase));

  return app;
};
