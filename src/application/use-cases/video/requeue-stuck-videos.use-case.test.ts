import { describe, expect, test } from 'bun:test';
import {
  aUser,
  aVideo,
  fixedClock,
  InMemoryUserRepository,
  InMemoryVideoRepository,
} from '../../../../test/support/fakes';
import { RequeueStuckVideosUseCase } from './requeue-stuck-videos.use-case';

const minuteMs = 60_000;
const now = '2026-12-12T12:00:00Z';

const setup = () => {
  const videos = new InMemoryVideoRepository();
  const users = new InMemoryUserRepository();
  users.users.push(aUser());
  const useCaseAt = (at: string) =>
    new RequeueStuckVideosUseCase(videos, users, fixedClock(at), {
      stuckAfterMs: 30 * minuteMs,
      batchSize: 100,
    });
  return { useCase: useCaseAt(now), useCaseAt, users, videos };
};

const stuck = () =>
  aVideo({ status: 'QUEUED', queuedAt: new Date('2026-12-12T11:29:59Z') });

describe('RequeueStuckVideosUseCase', () => {
  test('requests the processing again and keeps the video as it is', async () => {
    const { useCase, videos } = setup();
    videos.videos.push(stuck());

    expect(await useCase.execute()).toEqual({ affected: 1, errors: [] });

    expect(videos.videos).toEqual([stuck()]);
    expect(videos.commands).toEqual([
      expect.objectContaining({
        correlationId: stuck().id,
        occurredAt: '2026-12-12T12:00:00.000Z',
        payload: expect.objectContaining({ userEmail: 'grace@example.com' }),
      }),
    ]);
  });

  test('waits another 30 min before requesting it once more', async () => {
    const { useCaseAt, videos } = setup();
    videos.videos.push(stuck());

    await useCaseAt('2026-12-12T12:00:00Z').execute();
    await useCaseAt('2026-12-12T12:30:00Z').execute();
    expect(videos.commands).toHaveLength(1);

    await useCaseAt('2026-12-12T12:30:01Z').execute();
    expect(videos.commands).toHaveLength(2);
    expect(videos.commands[0]!.messageId).not.toBe(
      videos.commands[1]!.messageId,
    );
  });

  test.each([
    ['queued for exactly 30 min', { queuedAt: new Date('2026-12-12T11:30Z') }],
    ['already processing', { status: 'PROCESSING' }],
  ] as const)('leaves alone a video %s', async (_, overrides) => {
    const { useCase, videos } = setup();
    videos.videos.push({ ...stuck(), ...overrides });

    expect(await useCase.execute()).toEqual({ affected: 0, errors: [] });
    expect(videos.commands).toEqual([]);
  });

  test('requests nothing when the worker started in the meantime', async () => {
    const { useCase, videos } = setup();
    videos.videos.push({ ...stuck(), status: 'PROCESSING' });
    videos.listStuckInQueue = async () => [stuck()];

    expect(await useCase.execute()).toEqual({ affected: 0, errors: [] });
    expect(videos.commands).toEqual([]);
  });

  test('requests nothing when another replica did it in the meantime', async () => {
    const { useCase, videos } = setup();
    videos.videos.push(stuck());
    videos.requestedAgainAt.set(stuck().id, new Date(now));
    videos.listStuckInQueue = async () => [stuck()];

    expect(await useCase.execute()).toEqual({ affected: 0, errors: [] });
    expect(videos.commands).toEqual([]);
  });

  test('reports a video whose owner is missing and goes on with the others', async () => {
    const { useCase, videos } = setup();
    videos.videos.push({ ...stuck(), id: 'orphan', userId: 'gone' }, stuck());

    expect(await useCase.execute()).toEqual({
      affected: 1,
      errors: [new Error('Video orphan has no owner')],
    });
  });
});
