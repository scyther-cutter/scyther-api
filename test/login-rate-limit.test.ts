import { expect, spyOn, test } from 'bun:test';
import logger from '@lucas-pmelo/logger';
import { createTestApp } from './support/app';
import { startReplica } from './support/replica';

const { redis, request } = await createTestApp();

const post = (path: string, body: unknown, headers = {}) =>
  request(path, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });

const password = 'correct horse';
const uniqueEmail = () => `${crypto.randomUUID()}@example.com`;

const login = (email: string, attempted: string, forwardedFor?: string) =>
  post(
    '/auth/login',
    { email, password: attempted },
    forwardedFor && { 'x-forwarded-for': forwardedFor },
  );

async function registeredEmail() {
  const email = uniqueEmail();
  await post('/auth/register', { name: 'Grace Hopper', email, password });
  return email;
}

async function statusesOf(times: number, attempt: () => Promise<Response>) {
  const statuses: number[] = [];
  for (let made = 0; made < times; made++) {
    statuses.push((await attempt()).status);
  }
  return statuses;
}

async function expectTooManyAttempts(response: Response) {
  expect(response.status).toBe(429);
  expect(await response.json()).toEqual({
    error: { code: 'TOO_MANY_ATTEMPTS', message: expect.any(String) },
  });
  const retryAfter = Number(response.headers.get('retry-after'));
  expect(retryAfter).toBeGreaterThan(880);
  expect(retryAfter).toBeLessThanOrEqual(900);
}

test('the 6th attempt for an e-mail answers 429, even with the right password', async () => {
  const email = await registeredEmail();

  expect(await statusesOf(5, () => login(email, 'wrong'))).toEqual(
    Array(5).fill(401),
  );

  await expectTooManyAttempts(
    await login(` ${email.toUpperCase()} `, password),
  );
});

test('a successful login clears the count of the e-mail', async () => {
  const email = await registeredEmail();
  await statusesOf(4, () => login(email, 'wrong'));

  expect((await login(email, password)).status).toBe(200);

  expect(await statusesOf(6, () => login(email, 'wrong'))).toEqual([
    ...Array(5).fill(401),
    429,
  ]);
});

test('the 11th attempt from an IP answers 429, whatever the e-mails', async () => {
  const attempt = () => login(uniqueEmail(), 'wrong', '203.0.113.10');

  expect(await statusesOf(10, attempt)).toEqual(Array(10).fill(401));

  await expectTooManyAttempts(await attempt());
  expect((await login(uniqueEmail(), 'wrong', '203.0.113.11')).status).toBe(
    401,
  );
});

test('a successful login does not clear the count of the IP', async () => {
  const ip = '203.0.113.20';
  const email = await registeredEmail();
  await statusesOf(9, () => login(uniqueEmail(), 'wrong', ip));

  expect((await login(email, password, ip)).status).toBe(200);

  await expectTooManyAttempts(await login(email, password, ip));
});

test('forged X-Forwarded-For entries do not escape the limit of the IP', async () => {
  let forged = 0;
  const attempt = () =>
    login(uniqueEmail(), 'wrong', `198.51.100.${++forged}, 203.0.113.30`);

  expect(await statusesOf(11, attempt)).toEqual([...Array(10).fill(401), 429]);
});

test('attempts from a blocked IP do not count against the e-mail', async () => {
  const ip = '203.0.113.40';
  const email = await registeredEmail();
  await statusesOf(10, () => login(uniqueEmail(), 'wrong', ip));

  await statusesOf(6, () => login(email, 'wrong', ip));

  expect((await login(email, password, '203.0.113.41')).status).toBe(200);
});

test('accepts attempts again once the window is over', async () => {
  const replica = await startReplica({
    LOGIN_LIMIT_PER_EMAIL: '1',
    LOGIN_WINDOW_SECONDS: '2',
  });
  const body = JSON.stringify({ email: uniqueEmail(), password: 'wrong' });
  const attempt = () =>
    fetch(`${replica.url}/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
    });

  try {
    expect((await attempt()).status).toBe(401);
    const blocked = await attempt();
    expect(blocked.status).toBe(429);

    await Bun.sleep(Number(blocked.headers.get('retry-after')) * 1000);

    expect((await attempt()).status).toBe(401);
  } finally {
    replica.process.kill('SIGTERM');
    await replica.process.exited;
  }
});

test('login still works, without the limits, while Redis is down', async () => {
  const email = await registeredEmail();
  const warn = spyOn(logger, 'warn').mockImplementation(() => {});
  await redis.down();

  try {
    const refused = await Promise.all(
      Array.from({ length: 6 }, () => login(email, 'wrong')),
    );
    expect(refused.map(({ status }) => status)).toEqual(Array(6).fill(401));
    expect((await login(email, password)).status).toBe(200);
    expect(warn).toHaveBeenCalledWith(
      expect.objectContaining({ message: 'Rate limit not applied' }),
    );
  } finally {
    warn.mockRestore();
    await redis.up();
  }
});
