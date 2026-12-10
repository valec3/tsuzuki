import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting, HttpTestingController } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import axe from 'axe-core';
import { HomeComponent } from './home.component';

describe('HomeComponent', () => {
  let fixture: ComponentFixture<HomeComponent>;
  let http: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [HomeComponent],
      providers: [provideHttpClient(), provideHttpClientTesting(), provideNoopAnimations()],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(HomeComponent);
    fixture.detectChanges();
    http.expectOne((request) => request.url === '/api/items').flush([]);
    http.expectOne('/api/items/stats').flush({ total: 0, by_status: {}, total_chapters: 0 });
    fixture.detectChanges();
  });

  afterEach(() => http.verify());

  it('opens an accessible add-media dialog with URL and file cover inputs', async () => {
    const element: HTMLElement = fixture.nativeElement;
    expect(element.querySelector('main')).toBeTruthy();
    expect(element.querySelector('h1')?.textContent).toContain('Mi biblioteca');
    element.querySelector<HTMLButtonElement>('.add-trigger')?.click();
    fixture.detectChanges();
    const dialog = document.querySelector('.tsuzuki-dialog');
    expect(dialog?.textContent).toContain('Añadir un medio');
    expect(dialog?.querySelector('input[name="cover_url"]')).toBeTruthy();
    expect(dialog?.querySelector('input[name="cover_file"]')).toBeTruthy();
    const content = dialog?.querySelector('.mat-mdc-dialog-content');
    expect(content && getComputedStyle(content).backgroundColor).toBe('rgb(27, 29, 35)');
    expect(element.textContent).toContain('Tu biblioteca está vacía');
    const results = await axe.run(document.body);
    expect(results.violations).toHaveLength(0);
  });

  it('copies an AniList result and its cover URL into the dialog', async () => {
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.add-trigger')?.click();
    fixture.detectChanges();
    const search = document.querySelector<HTMLInputElement>('#catalog-query')!;
    search.value = 'Solo';
    search.dispatchEvent(new Event('input', { bubbles: true }));
    await new Promise((resolve) => setTimeout(resolve, 400));
    http.expectOne((request) => request.url === '/api/external/search' && request.params.get('q') === 'Solo')
      .flush({ results: [{
        id: 105398,
        title: 'Solo Leveling',
        title_native: null,
        type: 'manhwa',
        cover_url: 'https://s4.anilist.co/file/anilistcdn/media/manga/cover/example.jpg',
        synopsis: null,
        total_chapters: 200,
        source_url: 'https://anilist.co/manga/105398',
      }] });
    fixture.detectChanges();
    document.querySelector<HTMLButtonElement>('.results button')?.click();
    fixture.detectChanges();
    expect(document.querySelector<HTMLInputElement>('input[name="title"]')?.value).toBe('Solo Leveling');
    expect(document.querySelector<HTMLInputElement>('input[name="cover_url"]')?.value)
      .toBe('https://s4.anilist.co/file/anilistcdn/media/manga/cover/example.jpg');
    const coverInput = document.querySelector<HTMLInputElement>('input[name="cover_url"]')!;
    coverInput.value = 'https://example.com/my-cover.jpg';
    coverInput.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
    document.querySelector<HTMLButtonElement>('button[form="add-item-form"]')?.click();
    const create = http.expectOne('/api/items');
    expect(create.request.body.cover_url).toBe('https://example.com/my-cover.jpg');
    expect(create.request.body.external_id).toBe('105398');
    create.flush({ error: 'Duplicado' }, { status: 409, statusText: 'Conflict' });
  });

  it('passes the empty-library accessibility audit', async () => {
    const results = await axe.run(fixture.nativeElement);
    expect(results.violations).toHaveLength(0);
  });
});
