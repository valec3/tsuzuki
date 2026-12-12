import { Hono } from 'hono';
import { z } from 'zod';
import type { Env } from '../shared/types';
import { AppError } from '../shared/errors';
import { ulid } from '../shared/ulid';
import { CreateItemSchema, UpdateItemSchema } from './items.schemas';
import { coverKey } from '../covers/covers.routes';

const items = new Hono<Env>();

// ─── GET / — List items with filters ────────────────────────────────
items.get('/', async (c) => {
  const db = c.var.db;
  if (!db) {
    return c.json([]);
  }

  const status = c.req.query('status');

  const type = c.req.query('type');
  const q = c.req.query('q');
  const sort = c.req.query('sort') ?? 'updated_at';
  const order = c.req.query('order') ?? 'desc';

  let sql = 'SELECT * FROM media_items WHERE user_id = ?';
  const params: unknown[] = [c.get('auth').user.id];

  if (status) {
    sql += ' AND status = ?';
    params.push(status);
  }
  if (type) {
    sql += ' AND type = ?';
    params.push(type);
  }
  if (q) {
    sql += ' AND title LIKE ?';
    params.push(`%${q}%`);
  }

  const allowedSorts = ['updated_at', 'title', 'score', 'created_at'];
  const sortCol = allowedSorts.includes(sort) ? sort : 'updated_at';
  const sortOrder = order === 'asc' ? 'ASC' : 'DESC';
  sql += ` ORDER BY ${sortCol} ${sortOrder}`;

  const { results } = await db.prepare(sql).bind(...params).all();
  return c.json(results);
});

// ─── GET /stats — Resumen de estadísticas y contadores para la UI ──
items.get('/stats', async (c) => {
  const db = c.var.db;
  if (!db) {
    return c.json({ total: 0, by_status: {}, total_chapters: 0 });
  }

  // 1. Conteo agrupado por estado
  const statusQuery = await db
    .prepare('SELECT status, COUNT(*) as count FROM media_items WHERE user_id = ? GROUP BY status')
    .bind(c.get('auth').user.id)
    .all<{ status: string; count: number }>();

  // 2. Suma total de capítulos leídos
  const sumQuery = await db
    .prepare('SELECT COALESCE(SUM(current_chapter), 0) as total_chapters FROM media_items WHERE user_id = ?')
    .bind(c.get('auth').user.id)
    .first<{ total_chapters: number }>();

  const byStatus: Record<string, number> = {};
  let total = 0;
  for (const row of statusQuery.results) {
    byStatus[row.status] = row.count;
    total += row.count;
  }

  return c.json({
    total,
    by_status: byStatus,
    total_chapters: sumQuery?.total_chapters ?? 0,
  });
});

// ─── GET /:id — Get single item with history ───────────────────────
items.get('/:id', async (c) => {
  const db = c.var.db;
  const id = c.req.param('id');

  const userId = c.get('auth').user.id;
  const item = await db.prepare('SELECT * FROM media_items WHERE id = ? AND user_id = ?').bind(id, userId).first();
  if (!item) {
    throw new AppError('NOT_FOUND', 'Item not found', 404);
  }

  const { results: history } = await db
    .prepare('SELECT * FROM progress_history WHERE item_id = ? ORDER BY changed_at DESC')
    .bind(id)
    .all();

  return c.json({ ...item, history });
});

// ─── POST / — Create item ──────────────────────────────────────────
items.post('/', async (c) => {
  const db = c.var.db;
  const body = await c.req.json();
  const parsed = CreateItemSchema.safeParse(body);

  if (!parsed.success) {
    throw new AppError('VALIDATION_ERROR', JSON.stringify(parsed.error.flatten()), 400);
  }

  const id = ulid();
  const now = new Date().toISOString();
  const data = parsed.data;

  if (data.external_source !== 'manual') {
    const validId = /^\d+$/.test(data.external_id ?? '');
    if (!validId) throw new AppError('VALIDATION_ERROR', 'El identificador de la fuente no es válido.', 400);
    const duplicate = await db.prepare(
      'SELECT id FROM media_items WHERE user_id = ? AND external_source = ? AND external_id = ?',
    ).bind(c.get('auth').user.id, data.external_source, data.external_id).first();
    if (duplicate) throw new AppError('DUPLICATE_ITEM', 'Este título ya está en tu biblioteca.', 409);
  }

  try {
    await db
      .prepare(
        `INSERT INTO media_items (
          id, user_id, title, type, status, cover_url, synopsis,
          current_chapter, total_chapters, score, notes, source_url,
          external_id, external_source, started_at, finished_at,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      )
      .bind(
        id,
        c.get('auth').user.id,
        data.title,
        data.type,
        data.status,
        data.cover_url ?? null,
        data.synopsis ?? null,
        data.current_chapter,
        data.total_chapters ?? null,
        data.score ?? null,
        data.notes ?? null,
        data.source_url ?? null,
        data.external_id ?? null,
        data.external_source,
        data.started_at ?? null,
        data.finished_at ?? null,
        now,
        now,
      )
      .run();
  } catch (error) {
    if (data.external_source !== 'manual' && error instanceof Error && error.message.includes('UNIQUE constraint failed')) {
      throw new AppError('DUPLICATE_ITEM', 'Este título ya está en tu biblioteca.', 409);
    }
    throw error;
  }

  const item = await db.prepare('SELECT * FROM media_items WHERE id = ? AND user_id = ?').bind(id, c.get('auth').user.id).first();
  return c.json(item, 201);
});

const BulkCreateSchema = z.object({
  items: z.array(CreateItemSchema).min(1).max(100),
});

items.post('/bulk', async (c) => {
  const db = c.var.db;
  const userId = c.get('auth').user.id;
  const body = await c.req.json();
  const parsed = BulkCreateSchema.safeParse(body);

  if (!parsed.success) {
    throw new AppError('VALIDATION_ERROR', 'Lista de medios inválida.', 400);
  }

  const now = new Date().toISOString();
  const statements = parsed.data.items.map((data) =>
    db
      .prepare(
        `INSERT INTO media_items (
          id, user_id, title, type, status, cover_url, synopsis,
          current_chapter, total_chapters, score, notes, source_url,
          external_id, external_source, started_at, finished_at,
          created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .bind(
        ulid(),
        userId,
        data.title,
        data.type,
        data.status,
        data.cover_url ?? null,
        data.synopsis ?? null,
        data.current_chapter,
        data.total_chapters ?? null,
        data.score ?? null,
        data.notes ?? null,
        data.source_url ?? null,
        data.external_id ?? null,
        data.external_source,
        data.started_at ?? null,
        data.finished_at ?? null,
        now,
        now,
      ),
  );

  await db.batch(statements);
  return c.json({ imported: statements.length }, 201);
});

// ─── PATCH /:id — Update item ──────────────────────────────────────
items.patch('/:id', async (c) => {
  const db = c.var.db;
  const id = c.req.param('id');
  const body = await c.req.json();
  const parsed = UpdateItemSchema.safeParse(body);

  if (!parsed.success) {
    throw new AppError('VALIDATION_ERROR', JSON.stringify(parsed.error.flatten()), 400);
  }

  const userId = c.get('auth').user.id;
  const existing = await db.prepare('SELECT id, current_chapter, cover_url FROM media_items WHERE id = ? AND user_id = ?').bind(id, userId).first<{ id: string; current_chapter: number; cover_url: string | null }>();
  if (!existing) {
    throw new AppError('NOT_FOUND', 'Item not found', 404);
  }

  const updates = parsed.data;
  if (updates.cover_url?.startsWith('/api/') && updates.cover_url !== existing.cover_url) {
    throw new AppError('VALIDATION_ERROR', 'La URL de portada interna no se puede modificar manualmente.', 400);
  }
  const sets: string[] = ["updated_at = datetime('now')"];
  const vals: unknown[] = [];

  for (const [key, val] of Object.entries(updates)) {
    sets.push(`${key} = ?`);
    vals.push(val ?? null);
  }
  vals.push(id, userId);

  const updateStatement = db.prepare(`UPDATE media_items SET ${sets.join(', ')} WHERE id = ? AND user_id = ?`).bind(...vals);
  const statements = [updateStatement];
  if (updates.current_chapter !== undefined && updates.current_chapter !== existing.current_chapter) {
    statements.push(db.prepare(
      `INSERT INTO progress_history (id, item_id, from_chapter, to_chapter, changed_at)
       VALUES (?, ?, ?, ?, datetime('now'))`,
    ).bind(ulid(), id, existing.current_chapter, updates.current_chapter));
  }
  await db.batch(statements);
  if (updates.cover_url !== undefined && updates.cover_url !== existing.cover_url) {
    try {
      await c.env.tsuzuki_covers.delete(coverKey(userId, id));
    } catch (error) {
      console.warn('No se pudo borrar la portada anterior de R2:', error);
    }
  }

  const item = await db.prepare('SELECT * FROM media_items WHERE id = ? AND user_id = ?').bind(id, userId).first();
  return c.json(item);
});

// ─── DELETE /:id — Delete item (cascades history) ──────────────────
items.delete('/:id', async (c) => {
  const db = c.var.db;
  const id = c.req.param('id');

  const userId = c.get('auth').user.id;
  const result = await db.prepare('DELETE FROM media_items WHERE id = ? AND user_id = ?').bind(id, userId).run();

  if (result.meta.changes === 0) {
    throw new AppError('NOT_FOUND', 'Item not found', 404);
  }

  try {
    await c.env.tsuzuki_covers.delete(coverKey(userId, id));
  } catch (error) {
    console.warn('No se pudo borrar la portada del medio eliminado de R2:', error);
  }

  return c.json({ deleted: true });
});

export { items as itemsRouter };

