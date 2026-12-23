import { videoFileSchema } from '../video-file.schema';

export const getThumbnailSchema = videoFileSchema(
  'Get thumbnail',
  'Redireciona para a miniatura do vídeo no S3.',
);
