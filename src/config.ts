import { z } from 'zod';

const schema = z.object({
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  PORT: z.coerce.number().int().positive().default(3000),
  JWT_SECRET: z.string().min(32),
  JWT_TTL_SECONDS: z.coerce.number().int().positive().default(3600),
  OTEL_EXPORTER_OTLP_ENDPOINT: z.url().optional(),
});

export type Config = {
  databaseUrl: string;
  port: number;
  jwtSecret: string;
  jwtTtlSeconds: number;
  otlpEndpoint?: string;
};

export function loadConfig(env: Record<string, string | undefined>): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    throw new Error(`Invalid configuration:\n${z.prettifyError(parsed.error)}`);
  }
  return {
    databaseUrl: parsed.data.DATABASE_URL,
    port: parsed.data.PORT,
    jwtSecret: parsed.data.JWT_SECRET,
    jwtTtlSeconds: parsed.data.JWT_TTL_SECONDS,
    otlpEndpoint: parsed.data.OTEL_EXPORTER_OTLP_ENDPOINT,
  };
}
