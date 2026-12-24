import { describe, expect, test } from 'bun:test';
import {
  fixedClock,
  InMemoryOutbox,
  InMemoryVideoRepository,
} from '../../../../test/support/fakes';
import { PruneMessagesUseCase } from './prune-messages.use-case';

describe('PruneMessagesUseCase', () => {
  test('forgets the messages published and the events processed before the retention', async () => {
    const outbox = new InMemoryOutbox();
    const videos = new InMemoryVideoRepository();
    outbox.publishedAt = [
      new Date('2026-12-05T11:59:59Z'),
      new Date('2026-12-05T12:00:00Z'),
    ];
    videos.processedAt = [
      new Date('2026-12-01T00:00:00Z'),
      new Date('2026-12-04T00:00:00Z'),
      new Date('2026-12-12T00:00:00Z'),
    ];
    const useCase = new PruneMessagesUseCase(
      outbox,
      videos,
      fixedClock('2026-12-12T12:00:00Z'),
      { retentionMs: 7 * 24 * 3_600_000 },
    );

    expect(await useCase.execute()).toEqual({ affected: 3, errors: [] });

    expect(outbox.publishedAt).toEqual([new Date('2026-12-05T12:00:00Z')]);
    expect(videos.processedAt).toEqual([new Date('2026-12-12T00:00:00Z')]);
  });
});
