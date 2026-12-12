import { ChangeDetectionStrategy, Component, DestroyRef, inject, output, signal } from '@angular/core';
import { HttpClient, HttpErrorResponse, HttpParams } from '@angular/common/http';
import { NgOptimizedImage } from '@angular/common';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Subject, catchError, debounceTime, distinctUntilChanged, from, map, of, switchMap } from 'rxjs';
import type { CatalogResult } from '../../models/catalog.model';

type SearchType = 'all' | 'anime' | 'manga';
type SearchTerm = { q: string; type: SearchType };

@Component({
  selector: 'app-catalog-search',
  imports: [NgOptimizedImage],
  template: `
    <div class="catalog-search">
      <label for="catalog-query">Buscar en AniList</label>
      <div class="search-fields">
        <input id="catalog-query" type="search" autocomplete="off" maxlength="80"
          placeholder="Título de anime, manga o novela" [value]="query()" (input)="onQuery($event)" />
        <select aria-label="Tipo de medio en AniList" [value]="type()" (change)="onType($event)">
          <option value="all">Todos</option><option value="anime">Anime</option><option value="manga">Manga y novelas</option>
        </select>
      </div>
      <p class="hint">Selecciona un resultado para autocompletar el formulario, o ingresa los datos manualmente.</p>
      @if (loading()) { <p role="status">Buscando en AniList…</p> }
      @if (error()) { <p role="alert" class="error">{{ error() }}</p> }
      @if (!loading() && query().trim().length >= 2 && !error() && results().length === 0) {
        <p role="status">No se encontraron resultados en AniList.</p>
      }
      @if (results().length > 0) {
        <ul class="results" aria-label="Resultados de AniList">
          @for (result of results(); track result.id) {
            <li>
              <button type="button" (click)="select(result)">
                @if (result.cover_url) {
                  <img [ngSrc]="result.cover_url" width="44" height="60" [alt]="'Portada de ' + result.title" />
                } @else { <span class="no-cover" aria-hidden="true">✦</span> }
                <span><strong>{{ result.title }}</strong><small>{{ result.type }} · AniList</small></span>
              </button>
            </li>
          }
        </ul>
      }
    </div>
  `,
  styles: [`
    .catalog-search { display:grid; gap:.45rem; }
    label { color:#ead7ad; font-size:.85rem; font-weight:700; }
    .search-fields { display:flex; flex-wrap:wrap; gap:.4rem; }
    input, select { min-width:0; padding:.6rem; border:1px solid #777065; border-radius:5px; background:#101318; color:#f4f0e9; font:inherit; }
    input { flex:1 1 12rem; }
    select { flex:1 1 6rem; max-width:9rem; }
    .hint, p { margin:.1rem 0; color:#c6c0b5; font-size:.76rem; line-height:1.35; }
    .error { color:#ffb3ae; }
    .results { display:grid; gap:.3rem; max-height:260px; overflow:auto; margin:.3rem 0; padding:0; list-style:none; }
    .results button { display:flex; align-items:center; gap:.6rem; width:100%; padding:.35rem; border:1px solid #454951; border-radius:5px; background:#22272d; color:#f4f0e9; text-align:left; cursor:pointer; }
    .results button:hover, .results button:focus-visible { border-color:#e9c176; background:#31312d; }
    .results img, .no-cover { flex:none; width:44px; height:60px; object-fit:cover; border-radius:3px; }
    .no-cover { display:grid; place-items:center; background:#36312b; color:#e9c176; }
    .results strong, .results small { display:block; }
    .results strong { font-size:.83rem; line-height:1.25; }
    .results small { margin-top:.2rem; color:#c5bbab; font-size:.68rem; }
    :is(input, select, button):focus-visible { outline:3px solid #f1d89f; outline-offset:2px; }
    @media(max-width:480px) { select { max-width:none; } }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class CatalogSearchComponent {
  private readonly http = inject(HttpClient);
  private readonly destroyRef = inject(DestroyRef);
  private readonly terms = new Subject<SearchTerm>();
  readonly selected = output<CatalogResult>();
  protected readonly query = signal('');
  protected readonly type = signal<SearchType>('all');
  protected readonly results = signal<CatalogResult[]>([]);
  protected readonly loading = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    this.terms.pipe(
      debounceTime(350),
      distinctUntilChanged((a, b) => a.q === b.q && a.type === b.type),
      switchMap((term) => {
        if (term.q.length < 2) return of({ term, results: [] as CatalogResult[] });
        const params = new HttpParams().set('q', term.q).set('type', term.type);
        return this.http.get<{ results: CatalogResult[] }>('/api/external/search', { params }).pipe(
          map(({ results }) => ({ term, results: results.map((result) => ({ ...result, provider: 'anilist' as const })) })),
          catchError(() => from(this.searchAniListDirect(term.q, term.type)).pipe(
            map((results) => ({ term, results })),
            catchError((response: unknown) => {
              if (this.isCurrent(term)) {
                this.error.set(response instanceof HttpErrorResponse && typeof response.error?.error === 'string'
                  ? response.error.error
                  : 'No se pudo consultar AniList. Inténtalo de nuevo.');
              }
              return of({ term, results: [] as CatalogResult[] });
            }),
          )),
        );
      }),
      takeUntilDestroyed(this.destroyRef),
    ).subscribe(({ term, results }) => {
      if (this.isCurrent(term)) {
        this.results.set(results);
        this.loading.set(false);
      }
    });
  }

  protected onQuery(event: Event): void {
    this.query.set((event.target as HTMLInputElement).value);
    this.search();
  }

  protected onType(event: Event): void {
    this.type.set((event.target as HTMLSelectElement).value as SearchType);
    this.search();
  }

  protected select(result: CatalogResult): void {
    this.selected.emit(result);
    this.results.set([]);
    this.query.set('');
    this.loading.set(false);
    this.terms.next({ q: '', type: this.type() });
  }

  private async searchAniListDirect(q: string, type: SearchType): Promise<CatalogResult[]> {
    const hasType = type !== 'all';
    const query = `query SearchMedia($search: String!${hasType ? ', $type: MediaType!' : ''}) {
      Page(page: 1, perPage: 10) {
        media(search: $search${hasType ? ', type: $type' : ''}, isAdult: false, sort: SEARCH_MATCH) {
          id title { romaji english native } type format countryOfOrigin
          description(asHtml: false) coverImage { large } episodes chapters siteUrl
        }
      }
    }`;
    const res = await fetch('https://graphql.anilist.co', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query, variables: hasType ? { search: q, type: type.toUpperCase() } : { search: q } }),
    });
    if (!res.ok) throw new Error('AniList unavailable');
    const json = await res.json() as { data?: { Page?: { media?: any[] } } };
    const mediaList = json.data?.Page?.media ?? [];
    return mediaList.map((m) => ({
      id: m.id,
      provider: 'anilist' as const,
      title: m.title?.english || m.title?.romaji || m.title?.native || 'Sin título',
      title_native: m.title?.native ?? null,
      type: m.type === 'ANIME' ? 'anime' : m.format === 'NOVEL' ? 'novela_ligera' : m.countryOfOrigin === 'KR' ? 'manhwa' : m.countryOfOrigin === 'CN' ? 'manhua' : 'manga',
      cover_url: m.coverImage?.large ?? null,
      synopsis: m.description ?? null,
      total_chapters: m.type === 'ANIME' ? (m.episodes ?? null) : (m.chapters ?? null),
      source_url: m.siteUrl ?? `https://anilist.co/${String(m.type).toLowerCase()}/${m.id}`,
    }));
  }

  private isCurrent(term: SearchTerm): boolean {
    return term.q === this.query().trim() && term.type === this.type();
  }

  private search(): void {
    this.error.set(null);
    this.results.set([]);
    const q = this.query().trim();
    this.loading.set(q.length >= 2);
    this.terms.next({ q, type: this.type() });
  }
}
