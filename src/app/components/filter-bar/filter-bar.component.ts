import { ChangeDetectionStrategy, Component, computed, input, output, signal } from '@angular/core';
import { ItemOrder, ItemSort, ItemStatus, MediaItem, ItemStats, MediaType } from '../../models/item.model';

export type ViewMode = 'grid' | 'list';

@Component({
  selector: 'app-filter-bar',
  templateUrl: './filter-bar.component.html',
  styleUrl: './filter-bar.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
  host: {
    '(window:keydown)': 'onKeydown($event)',
  },
})
export class FilterBarComponent {
  // Inputs y outputs reactivos siguiendo las mejores prácticas de Angular
  readonly items = input<MediaItem[]>([]);
  readonly stats = input<ItemStats | null>(null);
  readonly activeStatus = input<ItemStatus | 'todos'>('todos');
  readonly activeType = input<MediaType | 'todos'>('todos');
  readonly searchQuery = input<string>('');
  readonly viewMode = input<ViewMode>('grid');
  readonly sort = input<ItemSort>('updated_at');
  readonly order = input<ItemOrder>('desc');

  readonly statusChange = output<ItemStatus | 'todos'>();
  readonly typeChange = output<MediaType | 'todos'>();
  readonly viewModeChange = output<ViewMode>();
  readonly sortChange = output<ItemSort>();
  readonly orderChange = output<ItemOrder>();
  readonly searchQueryChange = output<string>();

  // Estado interno para fallback en caso de uso standalone
  protected readonly internalStatus = signal<ItemStatus | 'todos'>('todos');
  protected readonly internalViewMode = signal<ViewMode>('grid');

  // Opciones de estado con etiquetas limpias acordes al diseño
  protected readonly statusOptions = [
    { value: 'todos' as const, label: 'Todos' },
    { value: 'en_curso' as const, label: 'En Curso' },
    { value: 'pendiente' as const, label: 'Pendientes' },
    { value: 'completado' as const, label: 'Completados' },
    { value: 'en_pausa' as const, label: 'Pausados' },
    { value: 'abandonado' as const, label: 'Abandonados' },
    { value: 'reconsumiendo' as const, label: 'Releyendo' },
  ];

  protected readonly sortOptions: { value: ItemSort; label: string }[] = [
    { value: 'updated_at', label: 'Última actualización' },
    { value: 'title', label: 'Título' },
    { value: 'score', label: 'Puntuación' },
    { value: 'created_at', label: 'Fecha de creación' },
  ];
  protected readonly typeOptions: { value: MediaType | 'todos'; label: string }[] = [
    { value: 'todos', label: 'Todos los tipos' }, { value: 'anime', label: 'Anime' },
    { value: 'manga', label: 'Manga' }, { value: 'manhwa', label: 'Manhwa' },
    { value: 'manhua', label: 'Manhua' }, { value: 'novela_ligera', label: 'Novela ligera' },
    { value: 'novela_web', label: 'Novela web' }, { value: 'donghua', label: 'Donghua' },
    { value: 'otro', label: 'Otro' },
  ];

  // Cálculo reactivo por estado para los badges numéricos
  // Cálculo reactivo por estado para los badges numéricos
  // Si el backend envía stats agregadas, las prioriza. De lo contrario, calcula sobre items().
  protected readonly statusCounts = computed(() => {
    const s = this.stats();
    if (s) {
      return {
        todos: s.total,
        en_curso: s.by_status['en_curso'] ?? 0,
        pendiente: s.by_status['pendiente'] ?? 0,
        completado: s.by_status['completado'] ?? 0,
        en_pausa: s.by_status['en_pausa'] ?? 0,
        abandonado: s.by_status['abandonado'] ?? 0,
        reconsumiendo: s.by_status['reconsumiendo'] ?? 0,
      };
    }

    const list = this.items();
    const counts: Record<string, number> = {
      todos: list.length,
      en_curso: 0,
      pendiente: 0,
      completado: 0,
      en_pausa: 0,
      abandonado: 0,
      reconsumiendo: 0,
    };
    for (const item of list) {
      if (counts[item.status] !== undefined) {
        counts[item.status]++;
      }
    }
    return counts;
  });

  protected get currentStatus(): ItemStatus | 'todos' {
    return this.activeStatus() !== 'todos' ? this.activeStatus() : this.internalStatus();
  }

  protected get currentViewMode(): ViewMode {
    return this.viewMode() ?? this.internalViewMode();
  }

  // Métricas reactivas para la fila superior (top-row)
  protected readonly readingTomosCount = computed(() => {
    const s = this.stats();
    if (s && s.total > 0) {
      return s.by_status['en_curso'] ?? 0;
    }
    const count = this.items().filter((i) => i.status === 'en_curso').length;
      return count;
  });

  protected readonly totalChaptersRead = computed(() => {
    const s = this.stats();
    if (s) {
      return s.total_chapters.toLocaleString('en-US');
    }
    const sum = this.items().reduce((acc, i) => acc + (i.current_chapter || 0), 0);
    return sum.toLocaleString('es-PE');
  });

  setStatus(status: ItemStatus | 'todos'): void {
    this.internalStatus.set(status);
    this.statusChange.emit(status);
  }

  setViewMode(mode: ViewMode): void {
    this.internalViewMode.set(mode);
    this.viewModeChange.emit(mode);
  }

  onSearchInput(event: Event): void {
    const target = event.target as HTMLInputElement;
    this.searchQueryChange.emit(target.value);
  }

  onSortChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value as ItemSort;
    this.sortChange.emit(value);
  }

  onTypeChange(event: Event): void { this.typeChange.emit((event.target as HTMLSelectElement).value as MediaType | 'todos'); }

  toggleOrder(): void { this.orderChange.emit(this.order() === 'asc' ? 'desc' : 'asc'); }

  onKeydown(event: KeyboardEvent): void {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
      event.preventDefault();
      const inputEl = document.querySelector<HTMLInputElement>('.grimoire-search');
      inputEl?.focus();
    }
  }
}
