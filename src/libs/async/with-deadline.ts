export async function withDeadline<T>(
  timeoutMs: number,
  message: string,
  action: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const deadline = new AbortController();
  const { promise: expired, reject } = Promise.withResolvers<never>();
  const timer = setTimeout(() => {
    const error = new Error(message);
    deadline.abort(error);
    reject(error);
  }, timeoutMs);

  try {
    return await Promise.race([action(deadline.signal), expired]);
  } finally {
    clearTimeout(timer);
  }
}
