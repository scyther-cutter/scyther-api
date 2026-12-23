import { describe, expect, test } from 'bun:test';
import type { VideoStatus } from '@/domain/video/entities/video';
import {
  decideTransition,
  type VideoState,
  type VideoTrigger,
} from './video-state-machine';

const queuedAt = new Date('2026-12-12T12:00:00Z');
const later = new Date('2026-12-12T12:05:00Z');
const expiresAt = new Date('2026-12-19T12:00:00Z');
const afterExpiry = new Date('2026-12-19T12:00:01Z');

const stateIn: Record<VideoStatus, VideoState> = {
  PENDING_UPLOAD: { status: 'PENDING_UPLOAD' },
  QUEUED: { status: 'QUEUED', queuedAt, expiresAt },
  PROCESSING: { status: 'PROCESSING', queuedAt, expiresAt },
  COMPLETED: { status: 'COMPLETED', queuedAt, expiresAt },
  FAILED: { status: 'FAILED', queuedAt, expiresAt, errorCode: 'NO_VIDEO' },
  EXPIRED: { status: 'EXPIRED', queuedAt, expiresAt },
  ABANDONED: { status: 'ABANDONED' },
};

const triggers = {
  UPLOAD_COMPLETED: { type: 'UPLOAD_COMPLETED' },
  UPLOAD_SIZE_MISMATCHED: { type: 'UPLOAD_SIZE_MISMATCHED' },
  UPLOAD_TIMED_OUT: { type: 'UPLOAD_TIMED_OUT' },
  PROCESSING_STARTED: { type: 'PROCESSING_STARTED', occurredAt: later },
  PROCESSING_COMPLETED: { type: 'PROCESSING_COMPLETED', occurredAt: later },
  PROCESSING_FAILED: { type: 'PROCESSING_FAILED', occurredAt: later },
  REPROCESS_REQUESTED: { type: 'REPROCESS_REQUESTED', at: later },
  EXPIRATION_REACHED: { type: 'EXPIRATION_REACHED', at: afterExpiry },
} satisfies { [T in VideoTrigger['type']]: VideoTrigger };

const discard = 'discard';
type Expected = VideoStatus | typeof discard;

const table: [VideoStatus, Record<VideoTrigger['type'], Expected>][] = [
  [
    'PENDING_UPLOAD',
    {
      UPLOAD_COMPLETED: 'QUEUED',
      UPLOAD_SIZE_MISMATCHED: 'FAILED',
      UPLOAD_TIMED_OUT: 'ABANDONED',
      PROCESSING_STARTED: discard,
      PROCESSING_COMPLETED: discard,
      PROCESSING_FAILED: discard,
      REPROCESS_REQUESTED: discard,
      EXPIRATION_REACHED: discard,
    },
  ],
  [
    'QUEUED',
    {
      UPLOAD_COMPLETED: discard,
      UPLOAD_SIZE_MISMATCHED: discard,
      UPLOAD_TIMED_OUT: discard,
      PROCESSING_STARTED: 'PROCESSING',
      PROCESSING_COMPLETED: 'COMPLETED',
      PROCESSING_FAILED: 'FAILED',
      REPROCESS_REQUESTED: discard,
      EXPIRATION_REACHED: discard,
    },
  ],
  [
    'PROCESSING',
    {
      UPLOAD_COMPLETED: discard,
      UPLOAD_SIZE_MISMATCHED: discard,
      UPLOAD_TIMED_OUT: discard,
      PROCESSING_STARTED: discard,
      PROCESSING_COMPLETED: 'COMPLETED',
      PROCESSING_FAILED: 'FAILED',
      REPROCESS_REQUESTED: discard,
      EXPIRATION_REACHED: discard,
    },
  ],
  [
    'COMPLETED',
    {
      UPLOAD_COMPLETED: discard,
      UPLOAD_SIZE_MISMATCHED: discard,
      UPLOAD_TIMED_OUT: discard,
      PROCESSING_STARTED: discard,
      PROCESSING_COMPLETED: discard,
      PROCESSING_FAILED: discard,
      REPROCESS_REQUESTED: 'QUEUED',
      EXPIRATION_REACHED: 'EXPIRED',
    },
  ],
  [
    'FAILED',
    {
      UPLOAD_COMPLETED: discard,
      UPLOAD_SIZE_MISMATCHED: discard,
      UPLOAD_TIMED_OUT: discard,
      PROCESSING_STARTED: discard,
      PROCESSING_COMPLETED: discard,
      PROCESSING_FAILED: discard,
      REPROCESS_REQUESTED: 'QUEUED',
      EXPIRATION_REACHED: 'EXPIRED',
    },
  ],
  [
    'EXPIRED',
    {
      UPLOAD_COMPLETED: discard,
      UPLOAD_SIZE_MISMATCHED: discard,
      UPLOAD_TIMED_OUT: discard,
      PROCESSING_STARTED: discard,
      PROCESSING_COMPLETED: discard,
      PROCESSING_FAILED: discard,
      REPROCESS_REQUESTED: discard,
      EXPIRATION_REACHED: discard,
    },
  ],
  [
    'ABANDONED',
    {
      UPLOAD_COMPLETED: discard,
      UPLOAD_SIZE_MISMATCHED: discard,
      UPLOAD_TIMED_OUT: discard,
      PROCESSING_STARTED: discard,
      PROCESSING_COMPLETED: discard,
      PROCESSING_FAILED: discard,
      REPROCESS_REQUESTED: discard,
      EXPIRATION_REACHED: discard,
    },
  ],
];

const cases = table.flatMap(([status, row]) =>
  Object.values(triggers).map(
    (trigger) => [status, trigger.type, row[trigger.type], trigger] as const,
  ),
);

describe('decideTransition', () => {
  test.each(cases)('%s + %s -> %s', (status, _, expected, trigger) => {
    expect(decideTransition(stateIn[status], trigger)).toEqual(
      expected === discard
        ? { type: 'discard', reason: 'INVALID_TRANSITION' }
        : { type: 'transition', to: expected },
    );
  });

  describe.each([
    'PROCESSING_STARTED',
    'PROCESSING_COMPLETED',
    'PROCESSING_FAILED',
  ] as const)('%s of a previous execution', (type) => {
    const occurredAt = new Date('2026-12-12T11:59:59.999Z');

    test.each([
      'QUEUED',
      'PROCESSING',
      'COMPLETED',
      'FAILED',
      'EXPIRED',
    ] as const)('is discarded as stale in %s', (status) => {
      expect(decideTransition(stateIn[status], { type, occurredAt })).toEqual({
        type: 'discard',
        reason: 'STALE_EVENT',
      });
    });
  });

  test('accepts an event that occurred exactly when the video was queued', () => {
    expect(
      decideTransition(stateIn.QUEUED, {
        type: 'PROCESSING_STARTED',
        occurredAt: queuedAt,
      }),
    ).toEqual({ type: 'transition', to: 'PROCESSING' });
  });

  test.each(['COMPLETED', 'FAILED'] as const)(
    'refuses to reprocess %s from expires_at on',
    (status) => {
      expect(
        decideTransition(stateIn[status], {
          type: 'REPROCESS_REQUESTED',
          at: expiresAt,
        }),
      ).toEqual({ type: 'discard', reason: 'PAST_EXPIRATION' });
    },
  );

  test('refuses to reprocess a video whose source was deleted by SIZE_MISMATCH', () => {
    expect(
      decideTransition(
        { status: 'FAILED', errorCode: 'SIZE_MISMATCH' },
        { type: 'REPROCESS_REQUESTED', at: later },
      ),
    ).toEqual({ type: 'discard', reason: 'SOURCE_DELETED' });
  });

  test.each(['COMPLETED', 'FAILED'] as const)(
    'expires %s exactly at expires_at, not before',
    (status) => {
      const expireAt = (at: Date) =>
        decideTransition(stateIn[status], { type: 'EXPIRATION_REACHED', at });

      expect(expireAt(later)).toEqual({
        type: 'discard',
        reason: 'NOT_EXPIRED_YET',
      });
      expect(expireAt(expiresAt)).toEqual({
        type: 'transition',
        to: 'EXPIRED',
      });
    },
  );

  test('does not expire a video that never got an expiration', () => {
    expect(
      decideTransition(
        { status: 'FAILED', errorCode: 'SIZE_MISMATCH' },
        { type: 'EXPIRATION_REACHED', at: afterExpiry },
      ),
    ).toEqual({ type: 'discard', reason: 'NOT_EXPIRED_YET' });
  });
});
