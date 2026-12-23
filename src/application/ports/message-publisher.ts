import type { ProcessVideoCommand } from '@/domain/video/messages/process-video-command';

export type OutgoingMessage = {
  routingKey: string;
  body: ProcessVideoCommand;
  headers: Record<string, string>;
};

export interface MessagePublisher {
  publish(message: OutgoingMessage): Promise<void>;
}
