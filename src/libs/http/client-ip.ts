export function clientIp(headers: Headers): string | undefined {
  const addedByIngress = headers.get('x-forwarded-for')?.split(',').at(-1);
  return addedByIngress?.trim() || undefined;
}
