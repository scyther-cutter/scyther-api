import Elysia from 'elysia';
import { loginRoute } from './login/login.route';
import { logoutRoute } from './logout/logout.route';
import { meRoute } from './me/me.route';
import { registerRoute } from './register/register.route';

export const authRoutes = () => {
  const app = new Elysia();

  app.use(registerRoute());
  app.use(loginRoute());
  app.use(logoutRoute());
  app.use(meRoute());

  return app;
};
