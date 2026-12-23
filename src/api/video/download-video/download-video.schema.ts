import { videoFileSchema } from '../video-file.schema';

export const downloadVideoSchema = videoFileSchema(
  'Download frames',
  'Redireciona para o .zip com os frames no S3.',
);
