import { describe, expect, test } from 'bun:test';
import { loadConfig } from './config';

const databaseUrl = 'postgres://scyther:scyther@localhost:5432/scyther';

describe('loadConfig', () => {
  test('uses port 3000 by default', () => {
    expect(loadConfig({ DATABASE_URL: databaseUrl })).toEqual({
      databaseUrl,
      port: 3000,
    });
  });

  test('reads the port from the environment', () => {
    expect(loadConfig({ DATABASE_URL: databaseUrl, PORT: '8080' }).port).toBe(
      8080,
    );
  });

  test('reads the optional OTLP endpoint', () => {
    expect(
      loadConfig({
        DATABASE_URL: databaseUrl,
        OTEL_EXPORTER_OTLP_ENDPOINT: 'http://tempo:4318',
      }).otlpEndpoint,
    ).toBe('http://tempo:4318');
  });

  test('names the missing variable', () => {
    expect(() => loadConfig({})).toThrow(/DATABASE_URL/);
  });
});
