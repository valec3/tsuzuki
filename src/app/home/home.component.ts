import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal, TemplateRef } from '@angular/core';
import { RouterLink } from '@angular/router';
import { ItemService } from '../services/item.service';
import { ItemCardComponent } from '../components/item-card/item-card.component';
import { CreateMediaItem, ItemSort, ItemStatus, MediaItem, MediaType } from '../models/item.model';
import { coverImageCandidates } from '../models/cover-url';
import { FilterBarComponent } from '../components/filter-bar/filter-bar.component';
import { AuthService, RegistrationSettings } from '../services/auth.service';
import { HttpClient } from '@angular/common/http';
import { CatalogSearchComponent } from '../components/catalog-search/catalog-search.component';
import type { CatalogResult } from '../models/catalog.model';
import { MatDialog, MatDialogModule, MatDialogRef } from '@angular/material/dialog';
import { BackupService } from '../services/backup.service';

@Component({
  selector: 'app-home',
  imports: [ItemCardComponent, FilterBarComponent, RouterLink, CatalogSearchComponent, MatDialogModule],
  templateUrl: './home.component.html',
  styleUrl: './home.component.css',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class HomeComponent implements OnInit {
  private readonly itemService = inject(ItemService);
  private readonly auth = inject(AuthService);
  private readonly http = inject(HttpClient);
  private readonly dialog = inject(MatDialog);
  private readonly backupService = inject(BackupService);
  private addDialogRef: MatDialogRef<unknown> | null = null;
  private backupDialogRef: MatDialogRef<unknown> | null = null;
  protected readonly backupBusy = signal(false);
  protected readonly backupError = signal<string | null>(null);
  protected readonly backupSuccess = signal<string | null>(null);
  protected readonly importFileSelected = signal<string | null>(null);
  private pendingBackupData: unknown = null;
  protected readonly createError = signal<string | null>(null);
  protected readonly createNotice = signal<string | null>(null);
  protected readonly creating = signal(false);
  private readonly failedListCovers = signal<ReadonlySet<string>>(new Set());
  protected readonly selectedCatalog = signal<CatalogResult | null>(null);
  protected readonly draftTitle = signal('');
  protected readonly draftCoverUrl = signal('');
  protected readonly failedPreviewUrl = signal('');
  protected readonly coverPreviewUrl = computed(() => {
    const value = this.draftCoverUrl().trim();
    try {
      const url = new URL(value);
      return ['https:', 'http:'].includes(url.protocol) && value !== this.failedPreviewUrl() ? value : null;
    } catch {
      return null;
    }
  });
  protected listCoverSrc(item: MediaItem): string | null {
    return coverImageCandidates(item).find((url) => !this.failedListCovers().has(`${item.id}:${url}`)) ?? null;
  }

  protected onListCoverError(item: MediaItem, url: string): void {
    this.failedListCovers.update((failed) => new Set([...failed, `${item.id}:${url}`]));
  }
  protected readonly settings = signal<RegistrationSettings | null>(null);
  protected readonly settingsMessage = signal<string | null>(null);
  protected readonly currentUser = this.auth.user;

  // Señales de solo lectura expuestas directamente desde el servicio
  protected readonly items = this.itemService.items;
  protected readonly loading = this.itemService.loading;
  protected readonly error = this.itemService.error;
  protected readonly activeStatus = this.itemService.activeStatus;
  protected readonly activeType = this.itemService.activeType;
  protected readonly searchQuery = this.itemService.searchQuery;
  protected readonly viewMode = this.itemService.viewMode;
  protected readonly sort = this.itemService.sort;
  protected readonly order = this.itemService.order;
  protected readonly stats = this.itemService.stats;

  ngOnInit(): void {
    // Al arrancar, intentamos cargar los ítems reales desde /api/items
    this.itemService.loadItems();
    if (this.auth.user()?.role === 'admin') {
      this.http.get<RegistrationSettings>('/api/admin/settings').subscribe({ next: (settings) => this.settings.set(settings) });
    }
  }

  protected signOut(): void { void this.auth.signOut(); }
  protected saveSettings(event: SubmitEvent): void {
    event.preventDefault();
    const settings = this.settings();
    const form = event.target as HTMLFormElement;
    const maxUsers = Number(new FormData(form).get('max_users'));
    if (!settings || !Number.isInteger(maxUsers) || maxUsers < 1) return;
    this.http.patch('/api/admin/settings', { registrations_open: settings.registrations_open === 1, max_users: maxUsers }).subscribe({
      next: () => { this.settings.update((value) => value ? { ...value, max_users: maxUsers } : value); this.settingsMessage.set('Configuración guardada.'); },
      error: () => this.settingsMessage.set('No se pudo guardar la configuración.'),
    });
  }
  protected toggleRegistrations(event: Event): void {
    const settings = this.settings();
    if (!settings) return;
    const open = (event.target as HTMLInputElement).checked;
    this.http.patch('/api/admin/settings', { registrations_open: open, max_users: settings.max_users }).subscribe({
      next: () => { this.settings.update((value) => value ? { ...value, registrations_open: Number(open) } : value); this.settingsMessage.set('Configuración guardada.'); },
      error: () => this.settingsMessage.set('No se pudo guardar la configuración.'),
    });
  }

  protected onIncrement(id: string): void {
    this.itemService.incrementProgress(id);
  }

  protected onRetry(): void {
    this.itemService.loadItems();
  }

  protected onStatusChange(status: ItemStatus | 'todos'): void {
    this.itemService.setActiveStatus(status);
  }

  protected onTypeChange(type: MediaType | 'todos'): void { this.itemService.setActiveType(type); }

  protected onSearchChange(query: string): void {
    this.itemService.setSearchQuery(query);
  }

  protected onViewModeChange(mode: 'grid' | 'list'): void {
    this.itemService.setViewMode(mode);
  }

  protected onSortChange(sort: ItemSort): void {
    this.itemService.setSort(sort);
  }

  protected onOrderChange(order: 'asc' | 'desc'): void { this.itemService.setOrder(order); }

  protected openAddDialog(template: TemplateRef<unknown>): void {
    this.createError.set(null);
    this.createNotice.set(null);
    this.addDialogRef = this.dialog.open(template, {
      width: 'min(640px, calc(100vw - 2rem))',
      maxWidth: 'none',
      maxHeight: '90dvh',
      panelClass: 'tsuzuki-dialog',
      ariaLabelledBy: 'add-item-title',
      autoFocus: '#catalog-query',
      restoreFocus: true,
    });
    this.addDialogRef.afterClosed().subscribe(() => this.onAddDialogClosed());
  }

  protected closeAddDialog(): void {
    if (!this.creating()) this.addDialogRef?.close();
  }

  protected openBackupDialog(template: TemplateRef<unknown>): void {
    this.backupError.set(null);
    this.backupSuccess.set(null);
    this.importFileSelected.set(null);
    this.pendingBackupData = null;
    this.backupDialogRef = this.dialog.open(template, {
      width: 'min(560px, calc(100vw - 2rem))',
      maxWidth: 'none',
      maxHeight: '90dvh',
      panelClass: 'tsuzuki-dialog',
      ariaLabelledBy: 'backup-dialog-title',
      restoreFocus: true,
    });
    this.backupDialogRef.afterClosed().subscribe(() => {
      this.backupDialogRef = null;
    });
  }

  protected closeBackupDialog(): void {
    if (!this.backupBusy()) this.backupDialogRef?.close();
  }

  protected onExportBackup(): void {
    this.backupService.downloadBackupFile();
    this.backupSuccess.set('Copia de respaldo generada para descarga.');
  }

  protected onBackupFileChange(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    this.backupError.set(null);
    this.backupSuccess.set(null);
    this.importFileSelected.set(file.name);

    const reader = new FileReader();
    reader.onload = () => {
      try {
        this.pendingBackupData = JSON.parse(reader.result as string);
      } catch {
        this.backupError.set('El archivo seleccionado no es un JSON válido.');
        this.pendingBackupData = null;
      }
    };
    reader.readAsText(file);
  }

  protected onRestoreBackup(): void {
    if (!this.pendingBackupData) {
      this.backupError.set('Selecciona un archivo JSON válido primero.');
      return;
    }

    this.backupBusy.set(true);
    this.backupError.set(null);
    this.backupService.importBackup(this.pendingBackupData).subscribe({
      next: (res) => {
        this.backupBusy.set(false);
        this.backupSuccess.set(`¡Restauración exitosa! Se importaron ${res.items_count} medios.`);
        this.pendingBackupData = null;
        this.itemService.loadItems();
      },
      error: (err) => {
        this.backupBusy.set(false);
        this.backupError.set(err?.error?.error || 'Error al restaurar la copia de seguridad.');
      },
    });
  }

  private onAddDialogClosed(): void {
    this.addDialogRef = null;
    this.selectedCatalog.set(null);
    this.draftTitle.set('');
    this.draftCoverUrl.set('');
    this.failedPreviewUrl.set('');
    this.createError.set(null);
  }

  protected onCatalogSelected(result: CatalogResult, titleInput: HTMLInputElement): void {
    this.selectedCatalog.set(result);
    this.draftTitle.set(result.title);
    this.draftCoverUrl.set(result.cover_url ?? '');
    this.failedPreviewUrl.set('');
    this.createError.set(null);
    titleInput.focus();
  }

  protected onTitleInput(event: Event): void {
    this.draftTitle.set((event.target as HTMLInputElement).value);
  }

  protected onCoverUrlInput(event: Event): void {
    this.draftCoverUrl.set((event.target as HTMLInputElement).value);
    this.failedPreviewUrl.set('');
  }

  protected clearCatalogSelection(): void {
    this.selectedCatalog.set(null);
  }

  protected onCreateItem(event: SubmitEvent): void {
    event.preventDefault();
    if (this.creating()) return;
    const form = event.target as HTMLFormElement;
    if (!form.reportValidity()) return;
    const data = new FormData(form);
    const selected = this.selectedCatalog();
    const coverUrl = String(data.get('cover_url') ?? '').trim() || null;
    const image = data.get('cover_file');
    const coverFile = image instanceof File && image.size > 0 ? image : null;
    if (coverFile && (coverFile.size > 5 * 1024 * 1024 || !['image/jpeg', 'image/png', 'image/webp'].includes(coverFile.type))) {
      this.createError.set('Selecciona una portada JPG, PNG o WebP de hasta 5 MB.');
      return;
    }
    const item: CreateMediaItem = {
      title: String(data.get('title') ?? '').trim(),
      type: String(data.get('type') ?? 'otro') as CreateMediaItem['type'],
      status: 'pendiente',
      ...(selected ? {
        synopsis: selected.synopsis,
        total_chapters: selected.total_chapters && selected.total_chapters > 0 ? selected.total_chapters : null,
        source_url: selected.source_url,
        external_id: String(selected.id),
        external_source: selected.provider,
      } : {}),
      cover_url: coverUrl,
    };
    if (!item.title) return;
    this.createError.set(null);
    this.creating.set(true);
    if (this.addDialogRef) this.addDialogRef.disableClose = true;
    const finish = () => {
      this.creating.set(false);
      this.itemService.showAllItems();
      this.addDialogRef?.close();
    };
    this.itemService.createItem(item).subscribe({
      next: (created) => {
        if (!coverFile) { finish(); return; }
        this.itemService.uploadCover(created.id, coverFile).subscribe({
          next: () => finish(),
          error: () => {
            finish();
            this.createNotice.set('El medio se guardó, pero el archivo de portada no pudo subirse. Puedes reintentarlo desde el detalle.');
          },
        });
      },
      error: (response: { status?: number }) => {
        this.creating.set(false);
        if (this.addDialogRef) this.addDialogRef.disableClose = false;
        this.createError.set(response.status === 409 ? 'Este título ya está en tu biblioteca.' : 'No se pudo guardar el medio. Inténtalo de nuevo.');
      },
    });
  }
}
