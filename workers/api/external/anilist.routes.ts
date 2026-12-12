import { Hono } from 'hono';
import { z } from 'zod';
import { AppError } from '../shared/errors';
import type { Env } from '../shared/types';

const external = new Hono<Env>();

const MediaSchema = z.object({
  id: z.number().int(),
  title: z.object({ romaji: z.string().nullable(), english: z.string().nullable(), native: z.string().nullable() }),
  type: z.enum(['ANIME', 'MANGA']),
  format: z.string().nullable(),
  countryOfOrigin: z.string().nullable(),
  description: z.string().nullable(),
  coverImage: z.object({ large: z.string().url().nullable() }).nullable(),
  episodes: z.number().int().nullable(),
  chapters: z.number().int().nullable(),
  siteUrl: z.string().url().nullable(),
});

const ResponseSchema = z.object({
  data: z.object({ Page: z.object({ media: z.array(MediaSchema) }) }).nullable(),
  errors: z.array(z.object({ message: z.string() })).optional(),
});

const mediaFields = `
  id
  title { romaji english native }
  type
  format
  countryOfOrigin
  description(asHtml: false)
  coverImage { large }
  episodes
  chapters
  siteUrl
`;

function searchQuery(hasType: boolean): string {
  return `
  query SearchMedia($search: String!${hasType ? ', $type: MediaType!' : ''}) {
    Page(page: 1, perPage: 10) {
      media(search: $search${hasType ? ', type: $type' : ''}, isAdult: false, sort: SEARCH_MATCH) {
        ${mediaFields}
      }
    }
  }
`;
}

function localType(media: z.infer<typeof MediaSchema>) {
  if (media.type === 'ANIME') return 'anime';
  if (media.format === 'NOVEL') return 'novela_ligera';
  if (media.countryOfOrigin === 'KR') return 'manhwa';
  if (media.countryOfOrigin === 'CN') return 'manhua';
  return 'manga';
}

external.get('/search', async (c) => {
  const q = c.req.query('q')?.trim() ?? '';
  const type = c.req.query('type') ?? 'all';
  if (q.length < 2 || q.length > 80 || !['all', 'anime', 'manga'].includes(type)) {
    throw new AppError('VALIDATION_ERROR', 'Escribe entre 2 y 80 caracteres y elige un tipo válido.', 400);
  }

  let response: Response;
  try {
    response = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Accept': 'application/json',
        'User-Agent': 'Tsuzuki/1.0',
      },
      body: JSON.stringify({
        query: searchQuery(type !== 'all'),
        variables: type === 'all' ? { search: q } : { search: q, type: type.toUpperCase() },
      }),
      signal: AbortSignal.timeout(10000),
    });
  } catch {
    throw new AppError('EXTERNAL_UNAVAILABLE', 'AniList no respondió. Inténtalo de nuevo.', 503);
  }

  if (response.status === 429) {
    const retryAfter = response.headers.get('Retry-After');
    if (retryAfter) c.header('Retry-After', retryAfter);
    throw new AppError('EXTERNAL_RATE_LIMIT', 'AniList alcanzó su límite de búsquedas. Inténtalo más tarde.', 429);
  }
  if (!response.ok) throw new AppError('EXTERNAL_UNAVAILABLE', 'No se pudo consultar AniList.', 502);

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new AppError('EXTERNAL_RESPONSE', 'AniList devolvió una respuesta inesperada.', 502);
  }
  const parsed = ResponseSchema.safeParse(payload);
  if (!parsed.success || !parsed.data.data || parsed.data.errors?.length) {
    throw new AppError('EXTERNAL_RESPONSE', 'AniList devolvió una respuesta inesperada.', 502);
  }

  const results = parsed.data.data.Page.media.map((media) => ({
      id: media.id,
      title: media.title.english || media.title.romaji || media.title.native || 'Sin título',
      title_native: media.title.native,
      type: localType(media),
      cover_url: media.coverImage?.large ?? null,
      synopsis: media.description,
      total_chapters: media.type === 'ANIME' ? media.episodes : media.chapters,
      source_url: media.siteUrl ?? `https://anilist.co/${media.type.toLowerCase()}/${media.id}`,
    }));
  c.header('Cache-Control', results.length ? 'private, max-age=60' : 'no-store');
  return c.json({ results });
});

export { external as anilistRouter };
