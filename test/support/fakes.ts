import type { CookieJar } from '@/adapters/input/http/auth/session-cookie';
import type { Clock } from '@/application/ports/clock';
import type { Counter } from '@/application/ports/counter';
import type {
  CompleteMultipartUploadInput,
  CompletionResult,
  ObjectStorage,
  PresignDownloadInput,
  PresignPartsInput,
  StoredObject,
} from '@/application/ports/object-storage';
import type {
  MessagePublisher,
  OutgoingMessage,
} from '@/application/ports/message-publisher';
import type { Outbox, PublishBatch } from '@/application/ports/outbox';
import type { PasswordHasher } from '@/application/ports/password-hasher';
import type { ProgressStore } from '@/application/ports/progress-store';
import type { RateLimiter } from '@/application/ports/rate-limiter';
import type { StatusPublisher } from '@/application/ports/status-publisher';
import type { TokenService } from '@/application/ports/token-service';
import type {
  UpdatesListener,
  VideoUpdates,
} from '@/application/ports/video-updates';
import { AppError } from '@/domain/errors';
import type { User } from '@/domain/user/entities/user';
import type { UserRepository } from '@/domain/user/repositories/user-repository';
import { isActive, type Video } from '@/domain/video/entities/video';
import type { Progress } from '@/domain/video/value-objects/progress';
import type { ProcessVideoCommand } from '@/domain/video/messages/process-video-command';
import type {
  ChangeVideo,
  BeforeDelete,
  ListOwnedVideos,
  VideoRepository,
  VideoTransition,
} from '@/domain/video/repositories/video-repository';
import { Cookie } from 'elysia';

export class InMemoryUserRepository implements UserRepository {
  readonly users: User[] = [];

  async create(user: User): Promise<void> {
    if (this.users.some((existing) => existing.email === user.email)) {
      throw new AppError('EMAIL_TAKEN', 'Este e-mail já está em uso.');
    }
    this.users.push(user);
  }

  async findByEmail(email: string): Promise<User | undefined> {
    return this.users.find((user) => user.email === email);
  }

  async findById(id: string): Promise<User | undefined> {
    return this.users.find((user) => user.id === id);
  }
}

export class FakePasswordHasher implements PasswordHasher {
  readonly verified: string[] = [];

  async hash(password: string): Promise<string> {
    return `hashed:${password}`;
  }

  async verify(password: string, hash: string): Promise<boolean> {
    this.verified.push(hash);
    return hash === `hashed:${password}`;
  }
}

export class FakeTokenService implements TokenService {
  async issue(userId: string) {
    return {
      token: `token-for:${userId}`,
      expiresAt: new Date('2026-12-12T13:00:00Z'),
    };
  }

  async verify(token: string): Promise<string | undefined> {
    return token.startsWith('token-for:')
      ? token.slice('token-for:'.length)
      : undefined;
  }
}

export class FakeRateLimiter implements RateLimiter {
  private readonly counts = new Map<string, number>();

  constructor(private readonly limit = Infinity) {}

  async hit(subject: string) {
    const count = (this.counts.get(subject) ?? 0) + 1;
    this.counts.set(subject, count);
    return count <= this.limit
      ? { allowed: true as const }
      : { allowed: false as const, retryAfterSeconds: 60 };
  }

  async reset(subject: string) {
    this.counts.delete(subject);
  }
}

export class InMemoryVideoRepository implements VideoRepository {
  readonly videos: Video[] = [];
  readonly commands: ProcessVideoCommand[] = [];
  readonly requestedAgainAt = new Map<string, Date>();
  processedAt: Date[] = [];
  readonly processedEvents = new Set<string>();

  async create(video: Video): Promise<void> {
    this.videos.push(video);
  }

  async findOwned(id: string, userId: string): Promise<Video | undefined> {
    return this.videos.find(
      (video) => video.id === id && video.userId === userId,
    );
  }

  async listOwned({ userId, status, after, limit }: ListOwnedVideos) {
    const position = ({ createdAt, id }: { createdAt: Date; id: string }) =>
      `${createdAt.toISOString()} ${id}`;
    return this.videos
      .filter((video) => video.userId === userId)
      .filter((video) => !status || video.status === status)
      .filter((video) => !after || position(video) < position(after))
      .toSorted((a, b) => (position(a) < position(b) ? 1 : -1))
      .slice(0, limit);
  }

  async listActive(userId: string) {
    return this.videos.filter(
      (video) => video.userId === userId && isActive(video.status),
    );
  }

  async listStaleUploads(createdBefore: Date, limit: number) {
    return this.videos
      .filter((video) => video.status === 'PENDING_UPLOAD')
      .filter((video) => video.createdAt < createdBefore)
      .toSorted((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
      .slice(0, limit);
  }

  async listExpired(at: Date, limit: number) {
    return this.videos
      .filter(({ status }) => status === 'COMPLETED' || status === 'FAILED')
      .filter(({ expiresAt }) => expiresAt && expiresAt <= at)
      .slice(0, limit);
  }

  async listStuckInQueue(requestedBefore: Date, limit: number) {
    return this.stuckInQueue(requestedBefore).slice(0, limit);
  }

  private stuckInQueue(requestedBefore: Date) {
    return this.videos
      .filter((video) => video.status === 'QUEUED')
      .filter((video) => this.lastRequestOf(video)! < requestedBefore);
  }

  private lastRequestOf({ id, queuedAt }: Video) {
    return this.requestedAgainAt.get(id) ?? queuedAt;
  }

  async requestAgain(
    videoId: string,
    requestedBefore: Date,
    command: ProcessVideoCommand,
  ) {
    const stuck = this.stuckInQueue(requestedBefore);
    if (!stuck.some((video) => video.id === videoId)) return false;
    this.requestedAgainAt.set(videoId, new Date(command.occurredAt));
    this.commands.push(command);
    return true;
  }

  async applyTransition({ from, video, command }: VideoTransition) {
    const index = this.videos.findIndex(
      (stored) => stored.id === video.id && stored.status === from,
    );
    if (index === -1) return false;
    this.videos[index] = video;
    if (command) this.commands.push(command);
    return true;
  }

  async deleteOwned(id: string, userId: string, beforeDelete: BeforeDelete) {
    const video = await this.findOwned(id, userId);
    if (!video) return false;
    await beforeDelete(video);
    this.videos.splice(this.videos.indexOf(video), 1);
    return true;
  }

  async deleteProcessedEvents(before: Date) {
    const kept = this.processedAt.filter(
      (processedAt) => processedAt >= before,
    );
    const deleted = this.processedAt.length - kept.length;
    this.processedAt = kept;
    return deleted;
  }

  async applyMessageOnce(
    messageId: string,
    videoId: string,
    change: ChangeVideo,
  ) {
    if (this.processedEvents.has(messageId)) return;
    this.processedEvents.add(messageId);
    const index = this.videos.findIndex((video) => video.id === videoId);
    const changed = change(this.videos[index]);
    if (changed) this.videos[index] = changed;
  }
}

export class FakeObjectStorage implements ObjectStorage {
  readonly started: { key: string; contentType: string }[] = [];

  readonly objects = new Map<string, StoredObject>();
  readonly completions: CompleteMultipartUploadInput[] = [];
  readonly aborted: { key: string; uploadId: string }[] = [];
  readonly abortFailures = new Map<string, Error>();
  readonly deleteFailures = new Map<string, Error>();
  completion: CompletionResult = 'completed';

  async abortMultipartUpload(key: string, uploadId: string) {
    const failure = this.abortFailures.get(uploadId);
    if (failure) throw failure;
    this.aborted.push({ key, uploadId });
  }

  async completeMultipartUpload(input: CompleteMultipartUploadInput) {
    this.completions.push(input);
    return this.completion;
  }

  async findObject(key: string) {
    return this.objects.get(key);
  }

  async deleteObject(key: string) {
    const failure = this.deleteFailures.get(key);
    if (failure) throw failure;
    this.objects.delete(key);
  }

  async startMultipartUpload(key: string, contentType: string) {
    this.started.push({ key, contentType });
    return `upload-${this.started.length}`;
  }

  async presignDownload(input: PresignDownloadInput) {
    const { key, expiresInSeconds, attachmentName } = input;
    const url = `https://s3.test/${key}?expires=${expiresInSeconds}`;
    return attachmentName === undefined ? url : `${url}&name=${attachmentName}`;
  }

  async presignParts(input: PresignPartsInput) {
    return input.partNumbers.map((partNumber) => ({
      partNumber,
      url: `https://s3.test/${input.key}?uploadId=${input.uploadId}&partNumber=${partNumber}&expires=${input.expiresInSeconds}`,
    }));
  }
}

export class InMemoryOutbox implements Outbox {
  pending: OutgoingMessage[] = [];
  publishedAt: Date[] = [];

  async publishPending(limit: number, publish: PublishBatch) {
    const published = await publish(this.pending.slice(0, limit));
    this.pending = this.pending.filter(
      (message) => !published.includes(message),
    );
  }

  async deletePublished(before: Date) {
    const kept = this.publishedAt.filter(
      (publishedAt) => publishedAt >= before,
    );
    const deleted = this.publishedAt.length - kept.length;
    this.publishedAt = kept;
    return deleted;
  }

  async countPending() {
    return this.pending.length;
  }

  async oldestPendingSeconds(): Promise<number> {
    throw new Error('not supported by the in-memory outbox');
  }
}

export class FakeMessagePublisher implements MessagePublisher {
  readonly published: OutgoingMessage[] = [];
  readonly refused = new Set<OutgoingMessage>();

  async publish(message: OutgoingMessage) {
    if (this.refused.has(message)) throw new Error('nacked');
    this.published.push(message);
  }
}

export class FakeStatusPublisher implements StatusPublisher {
  readonly published: Video[] = [];

  async publish(video: Video) {
    this.published.push(video);
  }
}

export class FakeCounter implements Counter {
  value = 0;

  inc() {
    this.value += 1;
  }
}

export class FakeVideoUpdates implements VideoUpdates {
  readonly statuses = new Map<string, UpdatesListener<string>>();
  readonly progress = new Map<string, UpdatesListener<Progress>>();

  onStatusChange(userId: string, listener: UpdatesListener<string>) {
    this.statuses.set(userId, listener);
    return () => {
      this.statuses.delete(userId);
    };
  }

  onProgress(videoId: string, listener: UpdatesListener<Progress>) {
    this.progress.set(videoId, listener);
    return () => {
      this.progress.delete(videoId);
    };
  }
}

export class InMemoryProgressStore implements ProgressStore {
  readonly progress = new Map<string, Progress>();

  async findLatest(videoId: string) {
    return this.progress.get(videoId);
  }
}

export const fixedClock = (iso = '2026-12-12T12:00:00Z'): Clock => ({
  now: () => new Date(iso),
});

export const aUser = (overrides: Partial<User> = {}): User => ({
  id: '0193f2a1-0000-7000-8000-000000000001',
  name: 'Grace Hopper',
  email: 'grace@example.com',
  passwordHash: 'hashed:correct horse',
  createdAt: new Date('2026-12-01T10:00:00Z'),
  ...overrides,
});

export const aVideo = (overrides: Partial<Video> = {}): Video => ({
  id: '0193f2a1-0000-7000-8000-0000000000a1',
  userId: aUser().id,
  originalFilename: 'holiday.mp4',
  contentType: 'video/mp4',
  sizeBytes: 1000,
  fps: 1,
  frameFormat: 'JPEG',
  status: 'PENDING_UPLOAD',
  sourceKey: 'uploads/user/video/source',
  uploadId: 'upload-1',
  reprocessCount: 0,
  createdAt: new Date('2026-12-12T11:00:00Z'),
  ...overrides,
});

export const cookieJar = (session?: unknown): CookieJar => ({
  scyther_session: new Cookie(
    'scyther_session',
    {},
    session === undefined ? {} : { value: session },
  ),
});
