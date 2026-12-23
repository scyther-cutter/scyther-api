import { describe, expect, test } from 'bun:test';
import {
  aVideo,
  InMemoryVideoRepository,
} from '../../../../test/support/fakes';
import { ListVideosUseCase } from './list-videos.use-case';

const { userId } = aVideo();

function listing(count: number) {
  const videos = new InMemoryVideoRepository();
  for (let index = 0; index < count; index++) {
    videos.videos.push(
      aVideo({
        id: `0193f2a1-0000-7000-8000-${String(index).padStart(12, '0')}`,
      }),
    );
  }
  return new ListVideosUseCase(videos);
}

describe('ListVideosUseCase', () => {
  test('follows the cursor until the last page', async () => {
    const useCase = listing(3);

    const first = await useCase.execute({ userId, limit: 2 });
    const second = await useCase.execute({
      userId,
      limit: 2,
      cursor: first.nextCursor!,
    });

    const ends = [...first.items, ...second.items].map(({ id }) => id.at(-1));
    expect(ends).toEqual(['2', '1', '0']);
    expect(second.nextCursor).toBeNull();
  });

  test('has no next page when the videos fit exactly', async () => {
    const page = await listing(20).execute({ userId });

    expect(page.items).toHaveLength(20);
    expect(page.nextCursor).toBeNull();
  });

  test('brings 20 videos when no limit is given', async () => {
    const page = await listing(21).execute({ userId });

    expect(page.items).toHaveLength(20);
    expect(page.nextCursor).toEqual(expect.any(String));
  });

  test('refuses an invalid cursor', async () => {
    await expect(
      listing(0).execute({ userId, cursor: 'forged' }),
    ).rejects.toMatchObject({ code: 'VALIDATION_ERROR' });
  });
});
