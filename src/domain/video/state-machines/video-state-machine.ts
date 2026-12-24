import { SIZE_MISMATCH, type VideoStatus } from '@/domain/video/entities/video';

export type VideoState = {
  status: VideoStatus;
  reprocessCount: number;
  queuedAt?: Date;
  expiresAt?: Date;
  errorCode?: string;
};

export type ProcessingEvent = {
  type: 'PROCESSING_STARTED' | 'PROCESSING_COMPLETED' | 'PROCESSING_FAILED';
  occurredAt: Date;
  execution?: number;
};

export type VideoTrigger =
  | { type: 'UPLOAD_COMPLETED' }
  | { type: 'UPLOAD_SIZE_MISMATCHED' }
  | { type: 'UPLOAD_TIMED_OUT' }
  | ProcessingEvent
  | { type: 'REPROCESS_REQUESTED'; at: Date }
  | { type: 'EXPIRATION_REACHED'; at: Date };

export type DiscardReason =
  | 'INVALID_TRANSITION'
  | 'STALE_EVENT'
  | 'PAST_EXPIRATION'
  | 'SOURCE_DELETED'
  | 'NOT_EXPIRED_YET';

export type Decision =
  | { type: 'transition'; to: VideoStatus }
  | { type: 'discard'; reason: DiscardReason };

const transitions: Record<
  VideoStatus,
  Partial<Record<VideoTrigger['type'], VideoStatus>>
> = {
  PENDING_UPLOAD: {
    UPLOAD_COMPLETED: 'QUEUED',
    UPLOAD_SIZE_MISMATCHED: 'FAILED',
    UPLOAD_TIMED_OUT: 'ABANDONED',
  },
  QUEUED: {
    PROCESSING_STARTED: 'PROCESSING',
    PROCESSING_COMPLETED: 'COMPLETED',
    PROCESSING_FAILED: 'FAILED',
  },
  PROCESSING: {
    PROCESSING_COMPLETED: 'COMPLETED',
    PROCESSING_FAILED: 'FAILED',
  },
  COMPLETED: {
    REPROCESS_REQUESTED: 'QUEUED',
    EXPIRATION_REACHED: 'EXPIRED',
  },
  FAILED: {
    REPROCESS_REQUESTED: 'QUEUED',
    EXPIRATION_REACHED: 'EXPIRED',
  },
  EXPIRED: {},
  ABANDONED: {},
};

const discard = (reason: DiscardReason): Decision => ({
  type: 'discard',
  reason,
});

export function decideTransition(
  video: VideoState,
  trigger: VideoTrigger,
): Decision {
  if (isFromPreviousExecution(video, trigger)) return discard('STALE_EVENT');

  const to = transitions[video.status][trigger.type];
  if (!to) return discard('INVALID_TRANSITION');

  if (trigger.type === 'REPROCESS_REQUESTED') {
    if (video.errorCode === SIZE_MISMATCH) return discard('SOURCE_DELETED');
    if (hasExpired(video, trigger.at)) return discard('PAST_EXPIRATION');
  }
  if (trigger.type === 'EXPIRATION_REACHED' && !hasExpired(video, trigger.at)) {
    return discard('NOT_EXPIRED_YET');
  }

  return { type: 'transition', to };
}

function isProcessingEvent(trigger: VideoTrigger): trigger is ProcessingEvent {
  return (
    trigger.type === 'PROCESSING_STARTED' ||
    trigger.type === 'PROCESSING_COMPLETED' ||
    trigger.type === 'PROCESSING_FAILED'
  );
}

function isFromPreviousExecution(video: VideoState, trigger: VideoTrigger) {
  if (!isProcessingEvent(trigger)) return false;
  if (trigger.execution !== undefined) {
    return trigger.execution !== video.reprocessCount;
  }
  return video.queuedAt !== undefined && trigger.occurredAt < video.queuedAt;
}

function hasExpired(video: VideoState, at: Date) {
  return video.expiresAt !== undefined && at >= video.expiresAt;
}
