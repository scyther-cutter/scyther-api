import type { IssuedToken } from '@/application/ports/token-service';
import type { LoginInput } from '@/application/use-cases/auth/login';
import type { RegisterInput } from '@/application/use-cases/auth/register';
import type { User } from '@/domain/user/entities/user';

export type AuthUseCases = {
  register(input: RegisterInput): Promise<User>;
  login(input: LoginInput): Promise<IssuedToken>;
  getCurrentUser(userId: string): Promise<User>;
};

const toUserResponse = (user: User) => ({
  id: user.id,
  name: user.name,
  email: user.email,
});

export function authController(useCases: AuthUseCases) {
  return {
    register: async (body: RegisterInput) =>
      toUserResponse(await useCases.register(body)),
    login: async (body: LoginInput) => {
      const { token, expiresAt } = await useCases.login(body);
      return { token, expiresAt: expiresAt.toISOString() };
    },
    me: async (userId: string) =>
      toUserResponse(await useCases.getCurrentUser(userId)),
  };
}

export type AuthController = ReturnType<typeof authController>;
