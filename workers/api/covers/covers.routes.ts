import { Hono, type Context } from 'hono';
import { AppError } from '../shared/errors';
import type { Env } from '../shared/types';

const covers = new Hono<Env>();
const MAX_COVER_BYTES = 5 * 1024 * 1024;

type CoverItem = { id: string; cover_url: string | null };

export function coverKey(userId: string, itemId: string): string {
  return `covers/${userId}/${itemId}`;
}

function imageType(bytes: Uint8Array): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image/jpeg';
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 && bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return 'image/png';
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8, 12)) === 'WEBP') return 'image/webp';
  return null;
}

function allowedCatalogCover(value: string): URL | null {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:') return null;
    if (url.hostname === 's4.anilist.co' && url.pathname.startsWith('/file/anilistcdn/media/')) return url;
  } catch { /* A relative R2 URL is not an upstream image. */ }
  return null;
}

async function ownedItem(c: Context<Env>): Promise<CoverItem> {
  const item = await c.var.db.prepare('SELECT id, cover_url FROM media_items WHERE id = ? AND user_id = ?')
    .bind(c.req.param('id'), c.get('auth').user.id).first<CoverItem>();
  if (!item) throw new AppError('NOT_FOUND', 'Medio no encontrado.', 404);
  return item;
}

covers.get('/:id/cover', async (c) => {
  const item = await ownedItem(c);
  if (!item.cover_url) throw new AppError('NOT_FOUND', 'Este medio no tiene portada.', 404);
  const key = coverKey(c.get('auth').user.id, item.id);
  let object = await c.env.tsuzuki_covers.get(key);

  if (!object) {
    const upstream = allowedCatalogCover(item.cover_url);
    if (!upstream) throw new AppError('NOT_FOUND', 'Portada no disponible.', 404);
    let response: Response;
    try {
      response = await fetch(upstream, { redirect: 'error', signal: AbortSignal.timeout(10000) });
    } catch {
      throw new AppError('COVER_UNAVAILABLE', 'No se pudo cargar la portada.', 502);
    }
    if (!response.ok || Number(response.headers.get('Content-Length') ?? 0) > MAX_COVER_BYTES) {
      throw new AppError('COVER_UNAVAILABLE', 'No se pudo cargar la portada.', 502);
    }
    const bytes = new Uint8Array(await response.arrayBuffer());
    const contentType = imageType(bytes);
    if (!contentType || bytes.byteLength > MAX_COVER_BYTES) {
      throw new AppError('COVER_UNAVAILABLE', 'La portada remota no es una imagen compatible.', 502);
    }
    await c.env.tsuzuki_covers.put(key, bytes, { httpMetadata: { contentType } });
    object = await c.env.tsuzuki_covers.get(key);
    if (!object) throw new AppError('COVER_UNAVAILABLE', 'No se pudo guardar la portada.', 502);
  }

  const headers = new Headers({ 'Cache-Control': 'private, max-age=60', 'X-Content-Type-Options': 'nosniff' });
  object.writeHttpMetadata(headers);
  return new Response(object.body, { status: 200, headers });
});

covers.put('/:id/cover', async (c) => {
  const item = await ownedItem(c);
  if (Number(c.req.header('Content-Length') ?? 0) > MAX_COVER_BYTES + 65536) {
    throw new AppError('COVER_TOO_LARGE', 'La portada debe pesar como máximo 5 MB.', 413);
  }
  const form = await c.req.formData();
  const file = form.get('cover');
  if (!(file instanceof File) || file.size === 0 || file.size > MAX_COVER_BYTES) {
    throw new AppError('VALIDATION_ERROR', 'Selecciona una imagen JPG, PNG o WebP de hasta 5 MB.', 400);
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const contentType = imageType(bytes);
  if (!contentType) throw new AppError('VALIDATION_ERROR', 'La imagen debe ser JPG, PNG o WebP.', 400);

  const key = coverKey(c.get('auth').user.id, item.id);
  await c.env.tsuzuki_covers.put(key, bytes, { httpMetadata: { contentType } });
  const coverUrl = `/api/items/${encodeURIComponent(item.id)}/cover?v=${crypto.randomUUID()}`;
  await c.var.db.prepare('UPDATE media_items SET cover_url = ?, updated_at = ? WHERE id = ? AND user_id = ?')
    .bind(coverUrl, new Date().toISOString(), item.id, c.get('auth').user.id).run();
  return c.json({ cover_url: coverUrl });
});

export { covers as coversRouter };
