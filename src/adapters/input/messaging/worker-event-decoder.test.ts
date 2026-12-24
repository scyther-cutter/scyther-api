import { describe, expect, test } from 'bun:test';
import { exampleOf } from '@test/support/worker-events';
import { decodeWorkerEvent, MalformedEventError } from './worker-event-decoder';

const encode = (value: unknown) => Buffer.from(JSON.stringify(value));

describe('decodeWorkerEvent', () => {
  test('ignores unknown fields', async () => {
    const example = await exampleOf('failed');

    const event: unknown = decodeWorkerEvent(
      encode({
        ...example,
        region: 'sa-east-1',
        payload: { ...example.payload, hint: 'x' },
      }),
    );

    expect(event).toEqual({
      messageId: '4b5c6d7e-8f9a-4b0c-9d1e-2f3a4b5c6d7e',
      type: 'evt.video.failed',
      version: 1,
      correlationId: '3f6c1e2a-8b4d-4c1f-9a7e-2d5b6c8e9f01',
      attempt: 1,
      occurredAt: new Date('2026-12-01T14:03:14.105Z'),
      payload: {
        videoId: '3f6c1e2a-8b4d-4c1f-9a7e-2d5b6c8e9f01',
        execution: 0,
        errorCode: 'INVALID_MEDIA',
        errorMessage: 'O arquivo enviado não é um vídeo válido.',
      },
    });
  });

  test('reads the nanoseconds and the offset that Go may write', async () => {
    const example = await exampleOf('processing-started');

    const { occurredAt } = decodeWorkerEvent(
      encode({ ...example, occurredAt: '2026-12-01T11:03:13.020123456-03:00' }),
    );

    expect(occurredAt).toEqual(new Date('2026-12-01T14:03:13.020Z'));
  });

  test('accepts an event from before the execution was sent', async () => {
    const example = await exampleOf('completed');
    const { execution: _, ...payload } = example.payload;

    const event = decodeWorkerEvent(encode({ ...example, payload }));

    expect(event.payload.execution).toBeUndefined();
  });

  test.each([-1, 1.5, '1'])('refuses the execution %p', async (execution) => {
    const example = await exampleOf('completed');

    expect(() =>
      decodeWorkerEvent(
        encode({ ...example, payload: { ...example.payload, execution } }),
      ),
    ).toThrow(MalformedEventError);
  });

  test.each([
    ['another version', { version: 2 }],
    ['an unknown type', { type: 'evt.video.paused' }],
    ['a message id that is not a UUID', { messageId: 'abc' }],
    ['a missing correlation id', { correlationId: undefined }],
    ['a missing attempt', { attempt: undefined }],
    ['an invalid date', { occurredAt: 'yesterday' }],
    ['a payload without the video', { payload: {} }],
  ])('refuses %s', async (_, override) => {
    const example = await exampleOf('completed');

    expect(() =>
      decodeWorkerEvent(encode({ ...example, ...override })),
    ).toThrow(MalformedEventError);
  });

  test('refuses a body that is not JSON', () => {
    expect(() => decodeWorkerEvent(Buffer.from('hi'))).toThrow(
      MalformedEventError,
    );
  });
});
