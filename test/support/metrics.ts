type SendRequest = (path: string) => Promise<Response>;

export const metricsReader =
  (request: SendRequest) =>
  async (metric: string): Promise<number> => {
    const exposed = await (await request('/metrics')).text();
    const [, value] =
      exposed.match(new RegExp(`^${metric} (\\S+)$`, 'm')) ?? [];
    if (value === undefined) throw new Error(`${metric} is not exposed`);
    return Number(value);
  };
