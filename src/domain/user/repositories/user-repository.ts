import type { User } from '@/domain/user/entities/user';

export interface UserRepository {
  create(user: User): Promise<void>;
  findByEmail(email: string): Promise<User | undefined>;
  findById(id: string): Promise<User | undefined>;
}
