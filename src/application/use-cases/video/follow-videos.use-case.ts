import type { ProgressStore } from '@/application/ports/progress-store';
import type {
  CancelSubscription,
  VideoSummary,
  VideoUpdates,
} from '@/application/ports/video-updates';
import { isActive } from '@/domain/video/entities/video';
import type { VideoRepository } from '@/domain/video/repositories/video-repository';
import type { Progress } from '@/domain/video/value-objects/progress';

export interface VideosFollower {
  statusChanged(video: VideoSummary): void;
  progressed(videoId: string, progress: Progress): void;
  failed(error: unknown): void;
}

export type StopFollowing = () => void;

export class FollowVideosUseCase {
  constructor(
    private readonly videoRepository: VideoRepository,
    private readonly videoUpdates: VideoUpdates,
    private readonly progressStore: ProgressStore,
  ) {}

  execute(userId: string, follower: VideosFollower): StopFollowing {
    const watched = new Map<string, CancelSubscription>();
    let stopped = false;
    let lastStep = Promise.resolve();

    const inOrder = (step: () => void | Promise<void>) => {
      lastStep = lastStep
        .then(() => (stopped ? undefined : step()))
        .catch((error) => {
          if (!stopped) follower.failed(error);
        });
    };

    const watch = (videoId: string) => {
      if (stopped || watched.has(videoId)) return;
      watched.set(videoId, this.watchProgress(videoId, follower));
    };

    const unwatch = (videoId: string) => {
      watched.get(videoId)?.();
      watched.delete(videoId);
    };

    const watchActiveVideos = async () => {
      const active = await this.videoRepository.listActive(userId);
      const activeIds = new Set(active.map(({ id }) => id));
      for (const videoId of watched.keys()) {
        if (!activeIds.has(videoId)) unwatch(videoId);
      }
      activeIds.forEach(watch);
    };

    const changeStatus = (video: VideoSummary) => {
      follower.statusChanged(video);
      if (isActive(video.status)) watch(video.id);
      else unwatch(video.id);
    };

    const cancelStatuses = this.videoUpdates.onStatus(userId, {
      subscribed: () => inOrder(watchActiveVideos),
      received: (video) => inOrder(() => changeStatus(video)),
    });

    return () => {
      stopped = true;
      cancelStatuses();
      for (const videoId of watched.keys()) unwatch(videoId);
    };
  }

  private watchProgress(
    videoId: string,
    follower: VideosFollower,
  ): CancelSubscription {
    let cancelled = false;
    let receivedLive = false;

    const cancel = this.videoUpdates.onProgress(videoId, {
      subscribed: async () => {
        receivedLive = false;
        const latest = await this.progressStore.findLatest(videoId);
        if (latest && !receivedLive && !cancelled) {
          follower.progressed(videoId, latest);
        }
      },
      received: (progress) => {
        receivedLive = true;
        follower.progressed(videoId, progress);
      },
    });

    return () => {
      cancelled = true;
      cancel();
    };
  }
}
