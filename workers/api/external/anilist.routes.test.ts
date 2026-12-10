import { afterEach, describe, expect, it, vi } from 'vitest';
import { anilistRouter } from './anilist.routes';

afterEach(() => vi.unstubAllGlobals());

describe('AniList search', () => {
  it('omits the type argument entirely when searching all media', async () => {
    const upstream = vi.fn(async (_url: string, _init?: RequestInit) =>
      Response.json({ data: { Page: { media: [] } } }),
    );
    vi.stubGlobal('fetch', upstream);

    const response = await anilistRouter.request('/search?q=dra&type=all');
    expect(response.status).toBe(200);
    const body = JSON.parse(String(upstream.mock.calls[0]?.[1]?.body)) as {
      query: string;
      variables: Record<string, unknown>;
    };
    expect(body.variables).toEqual({ search: 'dra' });
    expect(body.query).not.toContain('type: $type');
    expect(body.query).not.toContain('$type:');
  });

  it('maps GraphQL media into importable results and passes the search as a variable', async () => {
    const upstream = vi.fn(async (_url: string, _init?: RequestInit) => Response.json({
      data: {
        Page: {
          media: [{
            id: 123,
            title: { romaji: 'Example', english: null, native: null },
            type: 'MANGA',
            format: 'MANGA',
            countryOfOrigin: 'KR',
            description: 'Story',
            coverImage: { large: 'https://s4.anilist.co/file/anilistcdn/media/manga/cover/example.jpg' },
            episodes: null,
            chapters: 42,
            siteUrl: 'https://anilist.co/manga/123',
          }],
        },
      },
    }));
    vi.stubGlobal('fetch', upstream);

    const response = await anilistRouter.request('/search?q=Example&type=manga');
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      results: [{
        id: 123,
        title: 'Example',
        type: 'manhwa',
        total_chapters: 42,
        source_url: 'https://anilist.co/manga/123',
      }],
    });
    const body = JSON.parse(String(upstream.mock.calls[0]?.[1]?.body)) as { variables: { search: string; type: string } };
    expect(body.variables).toEqual({ search: 'Example', type: 'MANGA' });
  });
});
