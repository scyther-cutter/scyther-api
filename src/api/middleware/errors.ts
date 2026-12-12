import { Elysia } from 'elysia';

const errorBody = (code: string, message: string) => ({
  error: { code, message },
});

export function errors() {
  return new Elysia({ name: 'errors' }).onError(
    { as: 'global' },
    ({ code, status }) => {
      if (code === 'NOT_FOUND') {
        return status(404, errorBody('NOT_FOUND', 'Recurso não encontrado.'));
      }
    },
  );
}
