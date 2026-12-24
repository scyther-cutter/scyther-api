export type RateLimitResult =
  | { allowed: true }
  | { allowed: false; retryAfterSeconds: number };

export interface RateLimiter {
  hit(subject: string): Promise<RateLimitResult>;
  reset(subject: string): Promise<void>;
}
