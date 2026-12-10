import { APIError, betterAuth } from 'better-auth';
import type { Context, Next } from 'hono';
import type { Env } from './types';

export function createAuth(env: Env['Bindings'], origin: string) {
  const auth = betterAuth({
    database: env.tsuzuki_db,
    baseURL: env.BETTER_AUTH_URL || origin,
    secret: env.BETTER_AUTH_SECRET,
    trustedOrigins: [env.BETTER_AUTH_URL, 'http://localhost:4200', 'http://127.0.0.1:4200'].filter(
      (value): value is string => Boolean(value),
    ),
    emailAndPassword: {
      enabled: true,
      requireEmailVerification: false,
    },
    user: {
      additionalFields: {
        role: { type: 'string', required: true, defaultValue: 'user', input: false },
      },
    },
    databaseHooks: {
      user: {
        create: {
          before: async (user) => {
            const settings = await env.tsuzuki_db
              .prepare('SELECT registrations_open, max_users FROM app_settings WHERE id = 1')
              .first<{ registrations_open: number; max_users: number }>();
            const count = await env.tsuzuki_db
              .prepare('SELECT COUNT(*) AS total FROM user')
              .first<{ total: number }>();
            if (!settings || settings.registrations_open !== 1 || (count?.total ?? 0) >= settings.max_users) {
              throw new APIError('FORBIDDEN', { message: 'El registro está cerrado o se alcanzó el límite de usuarios.' });
            }
            return { data: { ...user, role: 'user' } };
          },
        },
      },
    },
  });
  return auth;
}

export type AuthSession = {
  user: { id: string; email: string; name: string; role: string };
  session: { id: string };
};

export async function sessionMiddleware(context: Context<Env>, next: Next): Promise<Response | void> {
  const auth = createAuth(context.env, new URL(context.req.url).origin);
  const session = await auth.api.getSession({ headers: context.req.raw.headers });
  if (!session) return context.json({ error: 'Inicia sesión para continuar.', code: 'UNAUTHORIZED' }, 401);
  context.set('auth', session as AuthSession);
  await next();
}
