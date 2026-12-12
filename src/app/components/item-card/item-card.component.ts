import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { NgOptimizedImage } from '@angular/common';
import { RouterLink } from '@angular/router';
import { MediaItem } from '../../models/item.model';
import { coverImageCandidates } from '../../models/cover-url';

@Component({
  selector: 'app-item-card',
  templateUrl: './item-card.component.html',
  styleUrl: './item-card.component.css',
  imports: [NgOptimizedImage, RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ItemCardComponent {
  /** Entrada obligatoria: el ítem a renderizar */
  readonly item = input.required<MediaItem>();
  private readonly failedCovers = signal<ReadonlySet<string>>(new Set());
  protected readonly coverSrc = computed(() =>
    coverImageCandidates(this.item()).find((url) => !this.failedCovers().has(url)) ?? null,
  );

  protected onCoverError(): void {
    const url = this.coverSrc();
    if (url) this.failedCovers.update((failed) => new Set([...failed, url]));
  }

  /** Salida: emite el ID del ítem cuando se hace click en +1 */
  readonly increment = output<string>();
  readonly chapterChange = output<{ id: string; chapter: number }>();
  protected readonly editingChapter = signal(false);

  /** Porcentaje de progreso calculado reactivamente */
  protected readonly progressPercentage = computed(() => {
    const current = this.item().current_chapter;
    const total = this.item().total_chapters;
    if (!total || total <= 0) return 0;
    return Math.min(100, Math.round((current / total) * 100));
  });

  /** Fecha formateada para el badge de creación */
  protected readonly formattedDate = computed(() => {
    const raw = this.item().created_at || this.item().started_at;
    if (!raw) return null;
    try {
      const d = new Date(raw);
      return d.toLocaleDateString('es-ES', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      });
    } catch {
      return null;
    }
  });

  protected onIncrementClick(event: MouseEvent): void {
    event.stopPropagation();
    this.increment.emit(this.item().id);
  }

  protected startEditChapter(event: MouseEvent, input?: HTMLInputElement): void {
    event.stopPropagation();
    event.preventDefault();
    this.editingChapter.set(true);
    setTimeout(() => {
      input?.focus();
      input?.select();
    });
  }

  protected commitChapter(raw: string): void {
    if (!this.editingChapter()) return;
    this.editingChapter.set(false);
    const parsed = Number(raw);
    if (Number.isInteger(parsed) && parsed >= 0 && parsed !== this.item().current_chapter) {
      this.chapterChange.emit({ id: this.item().id, chapter: parsed });
    }
  }

  protected onChapterKeydown(event: KeyboardEvent, input: HTMLInputElement): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      this.commitChapter(input.value);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      this.editingChapter.set(false);
    }
  }
}
