import type { MediaItem } from './item.model';

export function coverImageUrl(item: Pick<MediaItem, 'id' | 'cover_url'>): string | null {
  const url = item.cover_url;
  if (!url) return null;
  if (url.startsWith('https://s4.anilist.co/file/anilistcdn/media/')) {
    return `/api/items/${encodeURIComponent(item.id)}/cover`;
  }
  return url;
}

export function coverImageCandidates(item: Pick<MediaItem, 'id' | 'cover_url'>): string[] {
  const primary = coverImageUrl(item);
  if (!primary) return [];
  return primary === item.cover_url ? [primary] : [primary, item.cover_url!];
}
