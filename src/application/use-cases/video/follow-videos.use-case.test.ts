import { expect, test } from 'bun:test';
import type { Video } from '@/domain/video/entities/video';
import type { Progress } from '@/domain/video/value-objects/progress';
import {
  aUser,
  aVideo,
  FakeVideoUpdates,
  InMemoryProgressStore,
  InMemoryVideoRepository,
} from '../../../../test/support/fakes';
import { FollowVideosUseCase } from './follow-videos.use-case';

const userId = aUser().id;
const progressAt = (percent: number): Progress => ({
  percent,
  updatedAt: new Date('2026-12-12T12:00:00Z'),
});
const settled = () => Bun.sleep(1);

function following() {
  const videos = new InMemoryVideoRepository();
  const updates = new FakeVideoUpdates();
  const store = new InMemoryProgressStore();
  const statuses: Video[] = [];
  const percents: number[] = [];
  const failures: unknown[] = [];
  let ready = 0;
  const stop = new FollowVideosUseCase(videos, updates, store).execute(userId, {
    ready: () => ready++,
    statusChanged: (video) => statuses.push(video),
    progressed: (_, { percent }) => percents.push(percent),
    failed: (error) => failures.push(error),
  });
  return {
    videos,
    updates,
    store,
    statuses,
    percents,
    failures,
    stop,
    ready: () => ready,
  };
}

test('stops watching a video that finished while the active ones were being read', async () => {
  const { videos, updates, statuses } = following();
  const video = aVideo({ status: 'PROCESSING' });
  const reading = Promise.withResolvers<(typeof video)[]>();
  videos.listActive = () => reading.promise;

  updates.statuses.get(userId)!.subscribed();
  const completed = { ...video, status: 'COMPLETED' as const };
  videos.videos.push(completed);
  updates.statuses.get(userId)!.received(video.id);
  reading.resolve([video]);
  await settled();

  expect(statuses).toEqual([completed]);
  expect(updates.progress.size).toBe(0);
});

test('watches nothing when stopped while the active videos were being read', async () => {
  const { videos, updates, stop } = following();
  const reading = Promise.withResolvers<ReturnType<typeof aVideo>[]>();
  videos.listActive = () => reading.promise;

  updates.statuses.get(userId)!.subscribed();
  await settled();
  stop();
  reading.resolve([aVideo({ status: 'PROCESSING' })]);
  await settled();

  expect(updates.progress.size).toBe(0);
  expect(updates.statuses.size).toBe(0);
});

test('drops the stored progress when a newer one arrived first', async () => {
  const { videos, updates, store, percents } = following();
  const video = aVideo({ status: 'PROCESSING' });
  videos.videos.push(video);
  updates.statuses.get(userId)!.subscribed();
  await settled();
  const stored = Promise.withResolvers<Progress>();
  store.findLatest = () => stored.promise;

  updates.progress.get(video.id)!.subscribed();
  updates.progress.get(video.id)!.received(progressAt(70));
  stored.resolve(progressAt(68));
  await settled();

  expect(percents).toEqual([70]);
});

test('drops the stored progress of a video that finished meanwhile', async () => {
  const { videos, updates, store, percents } = following();
  const video = aVideo({ status: 'PROCESSING' });
  videos.videos.push(video);
  updates.statuses.get(userId)!.subscribed();
  await settled();
  const stored = Promise.withResolvers<Progress>();
  store.findLatest = () => stored.promise;

  updates.progress.get(video.id)!.subscribed();
  videos.videos[0] = { ...video, status: 'FAILED' };
  updates.statuses.get(userId)!.received(video.id);
  await settled();
  stored.resolve(progressAt(68));
  await settled();

  expect(percents).toEqual([]);
});

test('reviews the active videos when the subscription is restored', async () => {
  const { videos, updates, ready } = following();
  const [finished, started] = [
    aVideo({ id: 'finished', status: 'PROCESSING' }),
    aVideo({ id: 'started', status: 'QUEUED' }),
  ];
  videos.videos.push(finished);
  updates.statuses.get(userId)!.subscribed();
  await settled();
  expect([...updates.progress.keys()]).toEqual(['finished']);

  videos.videos.splice(0, 1, { ...finished, status: 'COMPLETED' }, started);
  updates.statuses.get(userId)!.subscribed();
  await settled();

  expect([...updates.progress.keys()]).toEqual(['started']);
  expect(ready()).toBe(2);
});

test('reports when the active videos cannot be read', async () => {
  const { videos, updates, failures } = following();
  const refused = new Error('connection refused');
  videos.listActive = () => Promise.reject(refused);

  updates.statuses.get(userId)!.subscribed();
  await settled();

  expect(failures).toEqual([refused]);
});

test('stops watching a video that no longer exists', async () => {
  const { videos, updates, statuses } = following();
  const video = aVideo({ status: 'QUEUED' });
  videos.videos.push(video);
  updates.statuses.get(userId)!.subscribed();
  await settled();

  videos.videos.pop();
  updates.statuses.get(userId)!.received(video.id);
  await settled();

  expect(updates.progress.size).toBe(0);
  expect(statuses).toEqual([]);
});

test('drops the stored progress of the execution before a reprocessing', async () => {
  const { videos, updates, store, percents } = following();
  const video = aVideo({
    status: 'QUEUED',
    queuedAt: new Date('2026-12-12T12:00:01Z'),
  });
  videos.videos.push(video);
  store.progress.set(video.id, progressAt(100));
  updates.statuses.get(userId)!.received(video.id);
  await settled();

  updates.progress.get(video.id)!.subscribed();
  await settled();

  expect(percents).toEqual([]);
});

test('drops the progress from before a reprocessing it was not told about', async () => {
  const { videos, updates, store, percents } = following();
  const video = aVideo({
    status: 'PROCESSING',
    queuedAt: new Date('2026-12-12T11:59:00Z'),
  });
  videos.videos.push(video);
  updates.statuses.get(userId)!.subscribed();
  await settled();
  store.progress.set(video.id, progressAt(100));
  videos.videos[0] = {
    ...video,
    status: 'QUEUED',
    queuedAt: new Date('2026-12-12T12:00:01Z'),
  };

  updates.statuses.get(userId)!.subscribed();
  await settled();
  updates.progress.get(video.id)!.subscribed();
  await settled();

  expect(percents).toEqual([]);
});
