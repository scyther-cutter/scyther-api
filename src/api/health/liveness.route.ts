import Elysia from 'elysia';

export const livenessRoute = () =>
  new Elysia().get('/health', () => ({ status: 'ok' }), {
    detail: { tags: ['Health'], summary: 'Checking API health' },
  });
