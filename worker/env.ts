export interface Actor {
  id: string;
  studentId: string;
  name: string;
  className: string;
  role: 'admin' | 'member';
  active: boolean;
  mustChangePassword: boolean;
  sessionVersion: number;
  joinedAt: number;
}
// Google sign-in settings: the client ID is a wrangler.jsonc var, the secret a
// Worker secret. Both are optional so a missing setup fails closed at runtime.
export type Env = Cloudflare.Env & { GOOGLE_CLIENT_ID?: string; GOOGLE_CLIENT_SECRET?: string };
