import { waitFor } from './wait-for';

export async function startReplica(env: Record<string, string> = {}) {
  const port = await freePort();
  const process = Bun.spawn(['bun', 'src/main.ts'], {
    env: { ...Bun.env, ...env, PORT: String(port) },
    stdout: 'pipe',
  });
  const output = new Response(process.stdout).text();
  await waitFor(() =>
    fetch(`http://localhost:${port}/ready`).then(
      ({ ok }) => ok,
      () => false,
    ),
  );
  return { process, output };
}

async function freePort() {
  const server = Bun.serve({ port: 0, fetch: () => new Response() });
  const { port } = server;
  await server.stop();
  return port;
}
