import { AppError } from '@/domain/errors';
import type { User } from '@/domain/user/entities/user';
import type { UserRepository } from '@/domain/user/repositories/user-repository';

export function getCurrentUser(dependencies: { users: UserRepository }) {
  return async (userId: string): Promise<User> => {
    const user = await dependencies.users.findById(userId);
    if (!user) {
      throw new AppError('UNAUTHORIZED', 'Sessão inválida ou expirada.');
    }
    return user;
  };
}
