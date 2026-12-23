import { afterEach, describe, expect, spyOn, test } from 'bun:test';
import logger from '@lucas-pmelo/logger';
import { Elysia, t } from 'elysia';
import { errors } from './errors';

const error = spyOn(logger, 'error').mockImplementation(() => {});
afterEach(() => error.mockClear());

const app = new Elysia()
  .use(errors())
  .get('/boom', () => {
    throw new Error('database exploded');
  })
  .get('/dependency-down', () => {
    throw Object.assign(new Error('connect to s3:9000'), {
      code: 'ECONNREFUSED',
    });
  })
  .get(
    '/wrong-shape',
    () => ({ unexpected: true }) as unknown as { id: string },
    {
      response: { 200: t.Object({ id: t.String() }) },
    },
  );

const get = (path: string) =>
  app.handle(new Request(`http://localhost${path}`));

const internalError = {
  error: { code: 'INTERNAL_ERROR', message: 'Erro interno do servidor.' },
};

describe('errors', () => {
  test('answers 500 in the standard format and logs an unexpected error', async () => {
    const response = await get('/boom');

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual(internalError);
    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({ error: 'Error: database exploded' }),
    );
  });

  test('answers 500 without leaking an error that carries its own code', async () => {
    const response = await get('/dependency-down');

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual(internalError);
    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({ error: 'Error: connect to s3:9000' }),
    );
  });

  test('answers 500, not 422, when the response breaks its own schema', async () => {
    const response = await get('/wrong-shape');

    expect(response.status).toBe(500);
    expect(await response.json()).toEqual(internalError);
    expect(error).toHaveBeenCalled();
  });
});
