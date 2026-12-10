import { Hono } from 'hono';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { coversRouter } from './covers.routes';
import { errorHandler } from '../shared/errors';
import type { Env } from '../shared/types';

afterEach(() => vi.unstubAllGlobals());

function appFor(item: { id: string; cover_url: string | null } | null, bucket: Partial<R2Bucket>) {
  const app = new Hono<Env>();
  const first = vi.fn(async () => item);
  const run = vi.fn(async () => ({ success: true }));
  const db = { prepare: () => ({ bind: () => ({ first, run }) }) } as unknown as D1Database;
  app.use('*', async (c, next) => {
    c.set('db', db);
    c.set('auth', { user: { id: 'user-1' } } as Env['Variables']['auth']);
    await next();
  });
  app.route('/api/items', coversRouter);
  app.onError(errorHandler);
  return { app, first, run, env: { tsuzuki_covers: bucket } as Env['Bindings'] };
}

describe('cover storage', () => {
  it('does not expose another user’s cover', async () => {
    const get = vi.fn();
    const { app, env } = appFor(null, { get });
    const response = await app.request('/api/items/other/cover', {}, env);
    expect(response.status).toBe(404);
    expect(get).not.toHaveBeenCalled();
  });

  it('rejects a file whose bytes are not a supported image', async () => {
    const put = vi.fn();
    const { app, env } = appFor({ id: 'item-1', cover_url: null }, { put });
    const form = new FormData();
    form.set('cover', new File(['<svg></svg>'], 'fake.jpg', { type: 'image/jpeg' }));
    const response = await app.request('/api/items/item-1/cover', { method: 'PUT', body: form }, env);
    expect(response.status).toBe(400);
    expect(put).not.toHaveBeenCalled();
  });

  it('imports an AniList image into R2 and serves it privately', async () => {
    const bytes = new Uint8Array([0xff, 0xd8, 0xff, 0xd9]);
    let stored = false;
    const bucket = {
      get: vi.fn(async () => stored ? {
        body: new Blob([bytes]).stream(),
        writeHttpMetadata: (headers: Headers) => headers.set('Content-Type', 'image/jpeg'),
      } : null),
      put: vi.fn(async () => { stored = true; }),
    };
    vi.stubGlobal('fetch', vi.fn(async () => new Response(bytes, { headers: { 'Content-Type': 'image/jpeg' } })));
    const { app, env } = appFor({ id: 'item-1', cover_url: 'https://s4.anilist.co/file/anilistcdn/media/cover.jpg' }, bucket);
    const response = await app.request('/api/items/item-1/cover', {}, env);
    expect(response.status).toBe(200);
    expect(response.headers.get('Content-Type')).toBe('image/jpeg');
    expect(response.headers.get('Cache-Control')).toBe('private, max-age=60');
    expect(bucket.put).toHaveBeenCalledOnce();
  });
});
