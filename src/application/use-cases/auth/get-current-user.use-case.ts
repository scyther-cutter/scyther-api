import { unauthorized } from '@/domain/errors';
import type { User } from '@/domain/user/entities/user';
import type { UserRepository } from '@/domain/user/repositories/user-repository';
import logger from '@lucas-pmelo/logger';

export class GetCurrentUserUseCase {
  constructor(private readonly userRepository: UserRepository) {}

  async execute(userId: string): Promise<User> {
    const user = await this.userRepository.findById(userId);

    if (!user) {
      logger.warn({ message: 'Token user not found', userId });

      throw unauthorized();
    }

    return user;
  }
}
