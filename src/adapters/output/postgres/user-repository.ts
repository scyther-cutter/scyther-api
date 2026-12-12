import { SQL } from 'bun';
import { AppError } from '@/domain/errors';
import type { User } from '@/domain/user/entities/user';
import type { UserRepository } from '@/domain/user/repositories/user-repository';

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

export function postgresUserRepository(sql: SQL): UserRepository {
  const findOne = async (rows: Promise<UserRow[]>) => {
    const [row] = await rows;
    return row && toUser(row);
  };

  return {
    async create(user) {
      try {
        await sql`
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
    },
    findByEmail: (email) =>
      findOne(sql`SELECT * FROM users WHERE email = ${email}`),
    findById: (id) => findOne(sql`SELECT * FROM users WHERE id = ${id}`),
  };
}
