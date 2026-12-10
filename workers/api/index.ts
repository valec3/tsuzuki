import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type { Env } from './shared/types';
import { createAuth, sessionMiddleware } from './shared/auth';
import { itemsRouter } from './items/items.routes';
import { progressRouter } from './progress/progress.routes';
import { healthRouter } from './health/health.routes';
import { anilistRouter } from './external/anilist.routes';
import { coversRouter } from './covers/covers.routes';
import { backupRouter } from './backup/backup.routes';
import { errorHandler } from './shared/errors';

const app = new Hono<Env>();

app.use(
  '*',
  cors({
    origin: '*',
    allowMethods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  }),
);

app.use('*', async (c, next) => {
  if (c.env?.tsuzuki_db) {
    c.set('db', c.env.tsuzuki_db);
  }
  await next();
});

app.on(['GET', 'POST'], '/api/auth/*', (c) =>
  createAuth(c.env, new URL(c.req.url).origin).handler(c.req.raw),
);
app.route('/api', healthRouter);
app.use('/api/*', async (c, next) => {
  if (c.req.path.startsWith('/api/auth/') || c.req.path === '/api/health') return next();
  return sessionMiddleware(c, next);
});
app.route('/api/items', itemsRouter);
app.route('/api/items', coversRouter);
app.route('/api/items', progressRouter);
app.route('/api/backup', backupRouter);
app.route('/api/external', anilistRouter);

app.get('/api/session', (c) => c.json(c.get('auth').user));

app.get('/api/admin/settings', async (c) => {
  if (c.get('auth').user.role !== 'admin') return c.json({ error: 'Forbidden' }, 403);
  const settings = await c.var.db
    .prepare('SELECT registrations_open, max_users FROM app_settings WHERE id = 1')
    .first();
  const users = await c.var.db.prepare('SELECT COUNT(*) AS total FROM user').first<{ total: number }>();
  return c.json({ ...settings, registered_users: users?.total ?? 0 });
});

app.patch('/api/admin/settings', async (c) => {
  if (c.get('auth').user.role !== 'admin') return c.json({ error: 'Forbidden' }, 403);
  const body = await c.req.json<{ registrations_open?: boolean; max_users?: number }>();
  if (
    (body.registrations_open !== undefined && typeof body.registrations_open !== 'boolean') ||
    (body.max_users !== undefined && (!Number.isInteger(body.max_users) || body.max_users < 1 || body.max_users > 100000)) ||
    (body.registrations_open === undefined && body.max_users === undefined)
  ) return c.json({ error: 'Configuración inválida.' }, 400);
  const current = await c.var.db.prepare('SELECT registrations_open, max_users FROM app_settings WHERE id = 1')
    .first<{ registrations_open: number; max_users: number }>();
  if (!current) return c.json({ error: 'Configuración no inicializada.' }, 500);
  await c.var.db.prepare('UPDATE app_settings SET registrations_open = ?, max_users = ?, updated_at = datetime(\'now\') WHERE id = 1')
    .bind(body.registrations_open === undefined ? current.registrations_open : Number(body.registrations_open), body.max_users ?? current.max_users).run();
  return c.json({ saved: true });
});

app.onError(errorHandler);
export default app;
