import type { User } from '@/domain/user/entities/user';

export const UserPresenter = {
  toHttp: (user: User) => ({
    id: user.id,
    name: user.name,
    email: user.email,
    createdAt: user.createdAt.toISOString(),
  }),
};
