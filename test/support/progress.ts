import { join } from 'node:path';

export type ProgressMessage = {
  version: number;
  videoId: string;
  percent: number;
  updatedAt: string;
};

export const exampleOfProgress = (): Promise<ProgressMessage> =>
  Bun.file(
    join(import.meta.dir, '../../contracts/examples/progress.json'),
  ).json();
