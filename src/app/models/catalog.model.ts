import type { MediaType } from './item.model';

export interface CatalogResult {
  id: string | number;
  provider: 'anilist';
  title: string;
  title_native: string | null;
  type: MediaType;
  cover_url: string | null;
  synopsis: string | null;
  total_chapters: number | null;
  source_url: string;
}
