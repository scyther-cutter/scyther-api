import type { ProgressStore } from '@/application/ports/progress-store';
import type {
  CancelSubscription,
  VideoUpdates,
} from '@/application/ports/video-updates';
import { isActive, type Video } from '@/domain/video/entities/video';
import type { VideoRepository } from '@/domain/video/repositories/video-repository';
import {
  progressOfCurrentExecution,
  type Progress,
} from '@/domain/video/value-objects/progress';

export interface VideosFollower {
  ready(): void;
  statusChanged(video: Video): void;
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
    const watched = new Map<
      string,
      { queuedAt?: Date; cancel: CancelSubscription }
    >();
    let stopped = false;
    let lastStep = Promise.resolve();

    const inOrder = (step: () => Promise<void>) => {
      lastStep = lastStep
        .then(() => (stopped ? undefined : step()))
        .catch((error) => {
          if (!stopped) follower.failed(error);
        });
    };

    const unwatch = (videoId: string) => {
      watched.get(videoId)?.cancel();
      watched.delete(videoId);
    };

    const watch = (video: Video) => {
      if (stopped) return;
      const { id, queuedAt } = video;
      const current = watched.get(id);
      if (current && current.queuedAt?.getTime() === queuedAt?.getTime()) {
        return;
      }
      unwatch(id);
      watched.set(id, {
        queuedAt,
        cancel: this.watchProgress(video, follower),
      });
    };

    const watchActiveVideos = async () => {
      follower.ready();
      const active = await this.videoRepository.listActive(userId);
      const activeIds = new Set(active.map(({ id }) => id));
      for (const videoId of watched.keys()) {
        if (!activeIds.has(videoId)) unwatch(videoId);
      }
      active.forEach(watch);
    };

    const sendCurrentStatus = async (videoId: string) => {
      const video = await this.videoRepository.findOwned(videoId, userId);
      if (stopped) return;
      if (video && isActive(video.status)) watch(video);
      else unwatch(videoId);
      if (video) follower.statusChanged(video);
    };

    const cancelStatuses = this.videoUpdates.onStatusChange(userId, {
      subscribed: () => inOrder(watchActiveVideos),
      received: (videoId) => inOrder(() => sendCurrentStatus(videoId)),
    });

    return () => {
      stopped = true;
      cancelStatuses();
      for (const videoId of watched.keys()) unwatch(videoId);
    };
  }

  private watchProgress(
    video: Video,
    follower: VideosFollower,
  ): CancelSubscription {
    const { id: videoId } = video;
    let cancelled = false;
    let receivedLive = false;

    const cancel = this.videoUpdates.onProgress(videoId, {
      subscribed: async () => {
        receivedLive = false;
        const latest = progressOfCurrentExecution(
          video,
          await this.progressStore.findLatest(videoId),
        );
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
