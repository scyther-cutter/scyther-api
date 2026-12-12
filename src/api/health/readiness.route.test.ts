import { describe, expect, spyOn, test } from 'bun:test';
import logger from '@lucas-pmelo/logger';
import { readinessRoute } from './readiness.route';

const ready = (checkDatabase: () => Promise<unknown>) =>
  readinessRoute(checkDatabase).handle(new Request('http://localhost/ready'));

describe('GET /ready', () => {
  test('is ready when the database answers', async () => {
    const response = await ready(async () => {});

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ status: 'ready' });
  });

  test('answers 503 and logs when the database is down', async () => {
    const warn = spyOn(logger, 'warn').mockImplementation(() => {});
    try {
      const response = await ready(async () => {
        throw new Error('connection refused');
      });

      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ status: 'not_ready' });
      expect(warn).toHaveBeenCalledWith(
        expect.objectContaining({ error: 'Error: connection refused' }),
      );
    } finally {
      warn.mockRestore();
    }
  });
});
