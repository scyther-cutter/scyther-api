export async function waitFor<T>(
  attempt: () => Promise<T | false>,
  timeoutMs = 5000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const result = await attempt();
    if (result) return result;
    await Bun.sleep(20);
  }
  throw new Error('timed out');
}
