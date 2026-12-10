import { Hono } from 'hono';
import { AppError } from '../shared/errors';
import type { Env } from '../shared/types';
import { ulid } from '../shared/ulid';
import { ImportBackupSchema } from './backup.schemas';

const backup = new Hono<Env>();

backup.get('/export', async (c) => {
  const db = c.var.db;
  const user = c.get('auth').user;

  const items = await db
    .prepare('SELECT * FROM media_items WHERE user_id = ? ORDER BY created_at ASC')
    .bind(user.id)
    .all();

  const history = await db
    .prepare(
      `SELECT ph.* FROM progress_history ph
       INNER JOIN media_items mi ON ph.item_id = mi.id
       WHERE mi.user_id = ?
       ORDER BY ph.changed_at ASC`,
    )
    .bind(user.id)
    .all();

  const payload = {
    version: 1,
    exported_at: new Date().toISOString(),
    user: {
      id: user.id,
      email: user.email,
    },
    items: items.results,
    progress_history: history.results,
  };

  const filename = `tsuzuki-backup-${new Date().toISOString().split('T')[0]}.json`;
  c.header('Content-Disposition', `attachment; filename="${filename}"`);
  return c.json(payload);
});

backup.post('/import', async (c) => {
  const db = c.var.db;
  const user = c.get('auth').user;

  const body = await c.req.json();
  const parsed = ImportBackupSchema.safeParse(body);

  if (!parsed.success) {
    throw new AppError('VALIDATION_ERROR', 'El formato del archivo de respaldo no es válido.', 400);
  }

  const { items, progress_history } = parsed.data;
  const now = new Date().toISOString();

  // Mapeo y generación de IDs consistentes
  const itemIds = new Set<string>();
  const itemStatements: any[] = [];

  for (const item of items) {
    const id = item.id || ulid();
    itemIds.add(id);

    itemStatements.push(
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
          id,
          user.id,
          item.title,
          item.type,
          item.status,
          item.cover_url ?? null,
          item.synopsis ?? null,
          item.current_chapter,
          item.total_chapters ?? null,
          item.score ?? null,
          item.notes ?? null,
          item.source_url ?? null,
          item.external_id ?? null,
          item.external_source,
          item.started_at ?? null,
          item.finished_at ?? null,
          item.created_at ?? now,
          item.updated_at ?? now,
        ),
    );
  }

  // Filtrar historiales para mantener integridad referencial con los items importados
  const historyStatements: any[] = [];
  for (const h of progress_history) {
    if (itemIds.has(h.item_id)) {
      historyStatements.push(
        db
          .prepare(
            `INSERT INTO progress_history (id, item_id, from_chapter, to_chapter, changed_at)
             VALUES (?, ?, ?, ?, ?)`,
          )
          .bind(h.id || ulid(), h.item_id, h.from_chapter, h.to_chapter, h.changed_at ?? now),
      );
    }
  }

  // Ejecución transaccional: elimina items del usuario y luego inserta los nuevos
  const statements = [
    db.prepare('DELETE FROM media_items WHERE user_id = ?').bind(user.id),
    ...itemStatements,
    ...historyStatements,
  ];

  await db.batch(statements);

  return c.json({
    imported: true,
    items_count: items.length,
    history_count: historyStatements.length,
  });
});

export { backup as backupRouter };
