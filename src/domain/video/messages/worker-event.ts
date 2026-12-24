type Event<Type extends string, Payload = unknown> = {
  messageId: string;
  type: Type;
  occurredAt: Date;
  payload: { videoId: string; execution?: number } & Payload;
};

export type ProcessingStarted = Event<'evt.video.processing-started'>;

export type VideoCompleted = Event<
  'evt.video.completed',
  {
    frameCount: number;
    durationSeconds: number;
    zipKey: string;
    zipSizeBytes: number;
    thumbnailKey: string;
  }
>;

export type VideoFailed = Event<
  'evt.video.failed',
  { errorCode: string; errorMessage: string }
>;

export type WorkerEvent = ProcessingStarted | VideoCompleted | VideoFailed;
