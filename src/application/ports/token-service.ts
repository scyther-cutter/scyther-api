export type IssuedToken = { token: string; expiresAt: Date };

export interface TokenService {
  issue(userId: string): Promise<IssuedToken>;
  verify(token: string): Promise<string | undefined>;
}
