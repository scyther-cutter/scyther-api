export interface LockRunner {
  runExclusive(name: string, work: () => Promise<void>): Promise<boolean>;
}
