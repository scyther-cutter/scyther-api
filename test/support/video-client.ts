import { startStack } from './stack';

export const MiB = 1024 * 1024;

export type CreatedVideo = {
  video: { id: string; status: string };
  upload: { partSize: number; parts: { partNumber: number; url: string }[] };
};

export const validVideo = {
  filename: 'holiday.mp4',
  sizeBytes: 5 * MiB,
  contentType: 'video/mp4',
};

type SendRequest = (path: string, init?: RequestInit) => Promise<Response>;

export function videoClient(request: SendRequest) {
  const post = (
    path: string,
    body: unknown,
    token?: string,
    headers: Record<string, string> = {},
  ) =>
    request(path, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(token && { authorization: `Bearer ${token}` }),
        ...headers,
      },
      body: JSON.stringify(body),
    });

  async function signedIn() {
    const credentials = {
      email: `uploader-${crypto.randomUUID()}@example.com`,
      password: 'correct horse',
    };
    const registered = await post('/auth/register', {
      name: 'Grace Hopper',
      ...credentials,
    });
    const { id } = (await registered.json()) as { id: string };
    const login = await post('/auth/login', credentials);
    const { token } = (await login.json()) as { token: string };
    return { id, token, email: credentials.email };
  }

  async function uploadedVideo({
    declaredBytes = 1000,
    sentBytes = 1000,
  } = {}) {
    const { s3 } = await startStack();
    const user = await signedIn();
    const response = await post(
      '/videos',
      { ...validVideo, sizeBytes: declaredBytes, fps: 0.5 },
      user.token,
    );
    const { video, upload } = (await response.json()) as CreatedVideo;
    const sent = await fetch(upload.parts[0]!.url, {
      method: 'PUT',
      body: new Uint8Array(sentBytes),
    });
    return {
      user,
      id: video.id,
      source: {
        Bucket: s3.bucket,
        Key: `uploads/${user.id}/${video.id}/source`,
      },
      parts: [{ partNumber: 1, etag: sent.headers.get('etag')! }],
    };
  }

  const complete = (
    { id, parts, user }: Awaited<ReturnType<typeof uploadedVideo>>,
    token = user.token,
    headers?: Record<string, string>,
  ) => post(`/videos/${id}/complete`, { parts }, token, headers);

  return { post, signedIn, uploadedVideo, complete };
}
