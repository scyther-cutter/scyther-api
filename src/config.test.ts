import { describe, expect, test } from 'bun:test';
import { loadConfig } from './config';

const databaseUrl = 'postgres://scyther:scyther@localhost:5432/scyther';
const jwtSecret = 'a-secret-with-at-least-32-characters';
const required = { DATABASE_URL: databaseUrl, JWT_SECRET: jwtSecret };

describe('loadConfig', () => {
  test('uses port 3000 and one-hour tokens by default', () => {
    expect(loadConfig(required)).toEqual({
      databaseUrl,
      port: 3000,
      jwtSecret,
      jwtTtlSeconds: 3600,
    });
  });

  test('reads the token lifetime from the environment', () => {
    expect(
      loadConfig({ ...required, JWT_TTL_SECONDS: '600' }).jwtTtlSeconds,
    ).toBe(600);
  });

  test('refuses a JWT secret shorter than 32 characters', () => {
    expect(() =>
      loadConfig({ DATABASE_URL: databaseUrl, JWT_SECRET: 'short' }),
    ).toThrow(/JWT_SECRET/);
  });

  test('reads the port from the environment', () => {
    expect(loadConfig({ ...required, PORT: '8080' }).port).toBe(8080);
  });

  test('reads the optional OTLP endpoint', () => {
    expect(
      loadConfig({
        ...required,
        OTEL_EXPORTER_OTLP_ENDPOINT: 'http://tempo:4318',
      }).otlpEndpoint,
    ).toBe('http://tempo:4318');
  });

  test('names the missing variables', () => {
    expect(() => loadConfig({})).toThrow(/DATABASE_URL[\s\S]*JWT_SECRET/);
  });
});
