import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import axe from 'axe-core';
import type { MediaItem } from '../../models/item.model';
import { ItemCardComponent } from './item-card.component';

describe('ItemCardComponent cover', () => {
  it('tries the original AniList image if the private cover route fails', async () => {
    await TestBed.configureTestingModule({
      imports: [ItemCardComponent],
      providers: [provideRouter([])],
    }).compileComponents();

    const fixture = TestBed.createComponent(ItemCardComponent);
    const cover = 'https://s4.anilist.co/file/anilistcdn/media/manga/cover/large.jpg';
    fixture.componentRef.setInput('item', {
      id: 'item-1', title: 'Solo Leveling', type: 'manhwa', status: 'pendiente',
      cover_url: cover, synopsis: null, current_chapter: 0, total_chapters: 201,
      score: null, notes: null, source_url: null, external_id: null,
      external_source: 'anilist', started_at: null, finished_at: null,
      created_at: '2026-11-23T00:00:00.000Z', updated_at: '2026-11-23T00:00:00.000Z',
    } satisfies MediaItem);
    fixture.detectChanges();

    const detailsLink = fixture.nativeElement.querySelector('.cover-link') as HTMLAnchorElement | null;
    expect(detailsLink?.getAttribute('href')).toBe('/items/item-1');
    expect(detailsLink?.getAttribute('aria-label')).toBe('Ver detalles de Solo Leveling');
    expect((await axe.run(fixture.nativeElement)).violations).toHaveLength(0);

    const image = () => fixture.nativeElement.querySelector('.cover-img') as HTMLImageElement | null;
    expect(image()?.getAttribute('src')).toBe('/api/items/item-1/cover');
    image()?.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(image()?.getAttribute('src')).toBe(cover);
    image()?.dispatchEvent(new Event('error'));
    fixture.detectChanges();
    expect(image()).toBeNull();
    expect(fixture.nativeElement.querySelector('.cover-placeholder')).toBeTruthy();
  });
});
