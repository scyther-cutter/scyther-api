import { Gauge } from 'prom-client';

export const sseConnections = new Gauge({
  name: 'scyther_api_sse_connections',
  help: 'Open SSE connections.',
  registers: [],
});
