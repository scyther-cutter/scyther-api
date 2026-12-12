export type LogEntry = { message: string } & Record<string, unknown>;

export interface Log {
  info(entry: LogEntry): void;
  warn(entry: LogEntry): void;
  error(entry: LogEntry): void;
}
