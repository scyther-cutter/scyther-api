import { errorResponseSchema } from '@/api/error-response.schema';
import { sessionSecurity } from '@/api/session-security';
import { t } from 'elysia';

export const deleteVideoSchema = {
  detail: {
    tags: ['Videos'],
    summary: 'Delete video',
    description:
      'Exclui o vídeo e apaga do S3 o original, o .zip e a miniatura. Em PENDING_UPLOAD, também aborta o upload. Recusado em QUEUED e PROCESSING.',
    security: sessionSecurity,
  },
  params: t.Object({ id: t.String({ format: 'uuid' }) }),
  response: {
    204: t.Void({ description: 'Vídeo excluído' }),
    401: errorResponseSchema(
      'Token ausente, inválido ou expirado (UNAUTHORIZED)',
    ),
    404: errorResponseSchema(
      'Vídeo inexistente ou de outra pessoa (VIDEO_NOT_FOUND)',
    ),
    409: errorResponseSchema(
      'O vídeo está em QUEUED ou PROCESSING (VIDEO_ACTIVE)',
    ),
    422: errorResponseSchema('Dados inválidos (VALIDATION_ERROR)'),
    500: errorResponseSchema('Erro interno do servidor'),
  },
};
