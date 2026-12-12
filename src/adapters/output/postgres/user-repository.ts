import type { User } from '@/domain/user/entities/user';
import type { UserRepository } from '@/domain/user/repositories/user-repository';
import { AppError } from '@/domain/errors';
import { SQL } from 'bun';

const uniqueViolation = '23505';
const emailConstraint = 'users_email_key';

type UserRow = {
  id: string;
  name: string;
  email: string;
  password_hash: string;
  created_at: Date;
};

const toUser = (row: UserRow): User => ({
  id: row.id,
  name: row.name,
  email: row.email,
  passwordHash: row.password_hash,
  createdAt: row.created_at,
});

export class PostgresUserRepository implements UserRepository {
  constructor(private readonly sql: SQL) {}

  async create(user: User): Promise<void> {
    try {
      await this.sql`
        INSERT INTO users (id, name, email, password_hash, created_at)
        VALUES (${user.id}, ${user.name}, ${user.email}, ${user.passwordHash}, ${user.createdAt})
      `;
    } catch (error) {
      if (
        error instanceof SQL.PostgresError &&
        error.errno === uniqueViolation &&
        error.constraint === emailConstraint
      ) {
        throw new AppError('EMAIL_TAKEN', 'Este e-mail já está em uso.');
      }
      throw error;
    }
  }

  findByEmail(email: string): Promise<User | undefined> {
    return this.findOne(this.sql`SELECT * FROM users WHERE email = ${email}`);
  }

  findById(id: string): Promise<User | undefined> {
    return this.findOne(this.sql`SELECT * FROM users WHERE id = ${id}`);
  }

  private async findOne(query: Promise<UserRow[]>) {
    const [row] = await query;
    return row && toUser(row);
  }
}
