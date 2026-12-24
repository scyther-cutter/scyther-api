import { Counter } from 'prom-client';

export const queuedVideos = new Counter({
  name: 'scyther_api_videos_queued_total',
  help: 'Processing requests accepted, from uploads and reprocessing.',
  registers: [],
});

export const completedVideos = new Counter({
  name: 'scyther_api_videos_completed_total',
  help: 'Videos whose processing completed.',
  registers: [],
});

export const failedVideos = new Counter({
  name: 'scyther_api_videos_failed_total',
  help: 'Videos whose processing failed.',
  registers: [],
});

export const discardedEvents = new Counter({
  name: 'scyther_api_events_discarded_total',
  help: 'Worker events discarded, by reason.',
  labelNames: ['reason'],
  registers: [],
});
