import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal } from '@angular/core';
import { DatePipe, NgOptimizedImage } from '@angular/common';
import { ActivatedRoute, Router } from '@angular/router';
import { RouterLink } from '@angular/router';
import { ItemService } from '../services/item.service';
import { ITEM_STATUS_OPTIONS, ItemStatus, MediaItemDetail, MediaType, UpdateMediaItem } from '../models/item.model';
import { coverImageCandidates } from '../models/cover-url';

@Component({
  selector: 'app-item-detail',
  templateUrl: './item-detail.component.html',
  styleUrl: './item-detail.component.css',
  imports: [DatePipe, NgOptimizedImage, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ItemDetailComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly itemsService = inject(ItemService);
  protected readonly item = signal<MediaItemDetail | null>(null);
  protected readonly loading = signal(true);
  protected readonly saving = signal(false);
  protected readonly uploadingCover = signal(false);
  private readonly failedCovers = signal<ReadonlySet<string>>(new Set());
  protected readonly coverSrc = computed(() => {
    const item = this.item();
    return item ? coverImageCandidates(item).find((url) => !this.failedCovers().has(url)) ?? null : null;
  });
  protected readonly error = signal<string | null>(null);
  protected readonly statuses = ITEM_STATUS_OPTIONS.filter((option) => option.value !== 'todos');
  protected readonly types: MediaType[] = ['anime', 'manga', 'manhwa', 'manhua', 'novela_ligera', 'novela_web', 'donghua', 'otro'];

  protected onCoverError(): void {
    const url = this.coverSrc();
    if (url) this.failedCovers.update((failed) => new Set([...failed, url]));
  }

  ngOnInit(): void { this.load(); }

  protected load(): void {
    const id = this.route.snapshot.paramMap.get('id');
    if (!id) { this.error.set('No se indicó el medio.'); this.loading.set(false); return; }
    this.loading.set(true);
    this.itemsService.getItem(id).subscribe({
      next: (item) => { this.item.set(item); this.loading.set(false); },
      error: () => { this.error.set('No se encontró el medio o no se pudo cargar.'); this.loading.set(false); },
    });
  }

  protected save(event: SubmitEvent): void {
    event.preventDefault();
    const current = this.item();
    const form = event.target as HTMLFormElement;
    if (!current || this.uploadingCover() || !form.reportValidity()) return;
    const values = new FormData(form);
    const nullable = (name: string): string | null => String(values.get(name) ?? '').trim() || null;
    const totalValue = nullable('total_chapters');
    const scoreValue = nullable('score');
    const update: UpdateMediaItem = {
      title: String(values.get('title') ?? '').trim(),
      type: String(values.get('type')) as MediaType,
      status: String(values.get('status')) as ItemStatus,
      cover_url: current.cover_url?.startsWith('/api/') && !nullable('cover_url')
        ? current.cover_url : nullable('cover_url'),
      synopsis: nullable('synopsis'),
      current_chapter: Number(values.get('current_chapter')),
      total_chapters: totalValue ? Number(totalValue) : null,
      score: scoreValue ? Number(scoreValue) : null,
      notes: nullable('notes'),
      source_url: nullable('source_url'),
      external_id: nullable('external_id'),
      external_source: String(values.get('external_source')) as MediaItemDetail['external_source'],
      started_at: nullable('started_at'),
      finished_at: nullable('finished_at'),
    };
    this.saving.set(true);
    this.error.set(null);
    this.itemsService.updateItem(current.id, update).subscribe({
      next: (saved) => {
        this.item.set({ ...saved, history: current.history });
        this.saving.set(false);
        this.itemsService.loadItems();
        void this.router.navigate(['/']);
      },
      error: () => { this.error.set('No se pudieron guardar los cambios. Revisa los datos e inténtalo otra vez.'); this.saving.set(false); },
    });
  }

  protected onCoverSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    const current = this.item();
    if (!file || !current || this.uploadingCover()) return;
    if (file.size > 5 * 1024 * 1024 || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      this.error.set('Selecciona una imagen JPG, PNG o WebP de hasta 5 MB.');
      input.value = '';
      return;
    }
    this.uploadingCover.set(true);
    this.error.set(null);
    this.itemsService.uploadCover(current.id, file).subscribe({
      next: ({ cover_url }) => {
        this.item.update((item) => item ? { ...item, cover_url } : item);
        this.itemsService.loadItems();
        this.uploadingCover.set(false);
        input.value = '';
      },
      error: () => {
        this.error.set('No se pudo subir la portada. Inténtalo de nuevo.');
        this.uploadingCover.set(false);
        input.value = '';
      },
    });
  }

  protected delete(): void {
    const current = this.item();
    if (!current || !window.confirm(`¿Eliminar “${current.title}” y su historial? Esta acción no se puede deshacer.`)) return;
    this.itemsService.deleteItem(current.id).subscribe({
      next: () => { this.itemsService.loadItems(); void this.router.navigateByUrl('/'); },
      error: () => this.error.set('No se pudo eliminar el medio.'),
    });
  }

}
