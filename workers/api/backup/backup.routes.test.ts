import { Hono } from 'hono';
import { describe, expect, it, vi } from 'vitest';
import { backupRouter } from './backup.routes';
import { errorHandler } from '../shared/errors';
import type { Env } from '../shared/types';

function createBackupApp(options?: {
  items?: any[];
  history?: any[];
  batchMock?: (stmts: any[]) => Promise<any>;
}) {
  const app = new Hono<Env>();
  const items = options?.items ?? [];
  const history = options?.history ?? [];
  const batch = options?.batchMock ?? vi.fn(async () => []);

  const db = {
    prepare: vi.fn((sql: string) => ({
      bind: vi.fn((...params: any[]) => ({
        all: vi.fn(async () => {
          if (sql.includes('progress_history')) return { results: history };
          return { results: items };
        }),
        first: vi.fn(async () => null),
        run: vi.fn(async () => ({ success: true })),
      })),
    })),
    batch,
  } as unknown as D1Database;

  app.use('*', async (c, next) => {
    c.set('db', db);
    c.set('auth', {
      user: { id: 'user-42', email: 'user42@test.com', name: 'Tester', role: 'user' },
      session: { id: 'sess-1' },
    });
    await next();
  });

  app.route('/api/backup', backupRouter);
  app.onError(errorHandler);

  return { app, db, batch };
}

describe('Backup API', () => {
  it('exports user items and history with Content-Disposition header', async () => {
    const mockItems = [
      { id: 'item-1', title: 'Frieren', type: 'anime', status: 'en_curso', current_chapter: 10 },
    ];
    const mockHistory = [
      { id: 'hist-1', item_id: 'item-1', from_chapter: 0, to_chapter: 10, changed_at: '2026-08-20' },
    ];
    const { app } = createBackupApp({ items: mockItems, history: mockHistory });

    const res = await app.request('/api/backup/export');
    expect(res.status).toBe(200);
    expect(res.headers.get('Content-Disposition')).toContain('attachment; filename="tsuzuki-backup-');

    const body = await res.json<any>();
    expect(body.version).toBe(1);
    expect(body.user.id).toBe('user-42');
    expect(body.items).toHaveLength(1);
    expect(body.items[0].title).toBe('Frieren');
    expect(body.progress_history).toHaveLength(1);
  });

  it('rejects an invalid backup format during import', async () => {
    const { app } = createBackupApp();

    const res = await app.request('/api/backup/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ version: 2, items: 'not an array' }),
    });

    expect(res.status).toBe(400);
    const body = await res.json<any>();
    expect(body.error).toContain('formato del archivo de respaldo');
  });

  it('imports valid backup data transacting for the authenticated user', async () => {
    const batchMock = vi.fn(async () => []);
    const { app } = createBackupApp({ batchMock });

    const backupData = {
      version: 1,
      items: [
        {
          id: 'item-imp-1',
          title: 'Dungeon Meshi',
          type: 'manga',
          status: 'completado',
          current_chapter: 97,
        },
      ],
      progress_history: [
        {
          id: 'hist-imp-1',
          item_id: 'item-imp-1',
          from_chapter: 90,
          to_chapter: 97,
        },
      ],
    };

    const res = await app.request('/api/backup/import', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(backupData),
    });

    expect(res.status).toBe(200);
    const body = await res.json<any>();
    expect(body.imported).toBe(true);
    expect(body.items_count).toBe(1);
    expect(body.history_count).toBe(1);
    expect(batchMock).toHaveBeenCalledTimes(1);
  });
});
