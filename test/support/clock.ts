import type { Clock } from '@/application/ports/clock';

export class TestClock implements Clock {
  private current = new Date('2026-12-12T12:00:00Z');

  now(): Date {
    return new Date(this.current);
  }

  advance(milliseconds: number): void {
    this.current = new Date(this.current.getTime() + milliseconds);
  }
}
