import { ChangeDetectionStrategy, Component, computed, inject, OnInit, signal, TemplateRef, viewChild } from '@angular/core';
import { DomSanitizer, SafeUrl } from '@angular/platform-browser';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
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
  private readonly route = inject(ActivatedRoute, { optional: true });
  private readonly router = inject(Router, { optional: true });
  private readonly sanitizer = inject(DomSanitizer);
  private readonly addDialogTemplate = viewChild<TemplateRef<unknown>>('addDialog');
  private readonly scanDialogTemplate = viewChild<TemplateRef<unknown>>('scanDialog');
  private addDialogRef: MatDialogRef<unknown> | null = null;
  private backupDialogRef: MatDialogRef<unknown> | null = null;
  private scanDialogRef: MatDialogRef<unknown> | null = null;
  protected readonly scanImportText = signal('');
  protected readonly scanBusy = signal(false);
  protected readonly scanError = signal<string | null>(null);
  protected readonly scanSuccess = signal<string | null>(null);
  protected readonly bookmarkletCopied = signal(false);
  protected readonly parsedScanItems = computed(() => this.parseScanLines(this.scanImportText()));
  protected readonly draftSourceUrl = signal<string | null>(null);
  protected readonly draftChapter = signal(0);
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
  protected readonly pastedCoverFile = signal<File | null>(null);
  private readonly pastedPreviewUrl = signal<string | null>(null);
  protected readonly coverPreviewUrl = computed(() => {
    const pasted = this.pastedPreviewUrl();
    if (pasted) return pasted;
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
    const params = this.route?.snapshot.queryParamMap;
    const addTitle = params?.get('add_title')?.trim();
    const addUrl = params?.get('add_url')?.trim();
    const addCover = params?.get('add_cover')?.trim();
    const addChapter = Number(params?.get('add_chapter') ?? 0);
    if (addTitle || addUrl) {
      if (addTitle) this.draftTitle.set(addTitle);
      if (addUrl) this.draftSourceUrl.set(addUrl);
      if (addCover) this.draftCoverUrl.set(addCover);
      if (Number.isInteger(addChapter) && addChapter >= 0) this.draftChapter.set(addChapter);
      const tpl = this.addDialogTemplate();
      if (tpl) setTimeout(() => this.openAddDialog(tpl));
      void this.router?.navigate([], { queryParams: {}, replaceUrl: true });
    }
    const importList = params?.get('import_list')?.trim();
    if (importList) {
      this.scanImportText.set(importList);
      const tpl = this.scanDialogTemplate();
      if (tpl) setTimeout(() => this.openScanDialog(tpl));
      void this.router?.navigate([], { queryParams: {}, replaceUrl: true });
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

  protected readonly quickTitle = signal('');
  protected readonly quickChapter = signal(0);
  protected readonly quickAdding = signal(false);

  protected onQuickAdd(event: SubmitEvent, titleInput: HTMLInputElement): void {
    event.preventDefault();
    const title = this.quickTitle().trim();
    if (!title || this.quickAdding()) return;
    const chapter = Math.max(0, Math.floor(Number(this.quickChapter()) || 0));
    this.quickAdding.set(true);
    this.itemService.createItem({
      title,
      type: 'manhwa',
      status: chapter > 0 ? 'en_curso' : 'pendiente',
      current_chapter: chapter,
    }).subscribe({
      next: () => {
        this.quickAdding.set(false);
        this.quickTitle.set('');
        this.quickChapter.set(0);
        this.itemService.showAllItems();
        titleInput.focus();
      },
      error: () => {
        this.quickAdding.set(false);
        this.createNotice.set('No se pudo agregar el título rápido.');
      },
    });
  }

  protected onChapterChange(event: { id: string; chapter: number }): void {
    this.itemService.setChapter(event.id, event.chapter);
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

  protected openScanDialog(template: TemplateRef<unknown>): void {
    this.scanError.set(null);
    this.scanSuccess.set(null);
    this.bookmarkletCopied.set(false);
    this.scanDialogRef = this.dialog.open(template, {
      width: 'min(620px, calc(100vw - 2rem))',
      maxWidth: 'none',
      maxHeight: '90dvh',
      panelClass: 'tsuzuki-dialog',
      ariaLabelledBy: 'scan-dialog-title',
      restoreFocus: true,
    });
    this.scanDialogRef.afterClosed().subscribe(() => {
      this.scanDialogRef = null;
    });
  }

  protected closeScanDialog(): void {
    if (!this.scanBusy()) this.scanDialogRef?.close();
  }

  protected onScanTextInput(event: Event): void {
    this.scanImportText.set((event.target as HTMLTextAreaElement).value);
    this.scanError.set(null);
    this.scanSuccess.set(null);
  }

  protected readonly listBookmarkletCopied = signal(false);

  protected getListExtractorSafeHref(): SafeUrl {
    return this.sanitizer.bypassSecurityTrustUrl(this.getListExtractorBookmarkletHref());
  }

  protected getBookmarkletSafeHref(): SafeUrl {
    return this.sanitizer.bypassSecurityTrustUrl(this.getBookmarkletHref());
  }

  protected getListExtractorBookmarkletHref(): string {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const script = `(()=>{const seen=new Set();const out=[];const links=document.querySelectorAll('a[href]');for(const a of links){const href=a.href||'';if(!/\\/(series|manga|manhwa|comic|obra|titulo|title|book|leer)\\//i.test(href))continue;const img=a.querySelector('img');const h=a.querySelector('h1,h2,h3,h4,[class*="title"],[class*="name"]');let t=(h?.innerText||img?.alt||a.innerText||'').trim().replace(/\\s+/g,' ');if(!t||t.length<2||t.length>150)continue;const key=t.toLowerCase();if(seen.has(key))continue;seen.add(key);out.push(t+' | 0 | '+href);}if(out.length===0){alert('No se detectaron mangas en esta página. Asegúrate de estar en tu lista de Siguiendo o Biblioteca.');return;}window.open('${origin}/?import_list='+encodeURIComponent(out.slice(0,100).join('\\n')),'_blank');})();`;
    return `javascript:${encodeURIComponent(script)}`;
  }

  protected copyListBookmarklet(): void {
    if (typeof navigator === 'undefined' || !navigator.clipboard) return;
    void navigator.clipboard.writeText(this.getListExtractorBookmarkletHref()).then(() => {
      this.listBookmarkletCopied.set(true);
    });
  }

  protected getBookmarkletHref(): string {
    const origin = typeof window !== 'undefined' ? window.location.origin : '';
    const script = `(()=>{const t=document.querySelector('h1')?.innerText?.trim()||document.title.split('|')[0].split('-')[0].trim();const c=document.querySelector('meta[property="og:image"]')?.content||'';const u=location.href;window.open('${origin}/?add_title='+encodeURIComponent(t)+'&add_url='+encodeURIComponent(u)+'&add_cover='+encodeURIComponent(c),'_blank');})();`;
    return `javascript:${encodeURIComponent(script)}`;
  }

  protected copyBookmarklet(): void {
    if (typeof navigator === 'undefined' || !navigator.clipboard) return;
    void navigator.clipboard.writeText(this.getBookmarkletHref()).then(() => {
      this.bookmarkletCopied.set(true);
    });
  }

  protected onImportScans(): void {
    const items = this.parsedScanItems();
    if (items.length === 0 || this.scanBusy()) return;
    this.scanBusy.set(true);
    this.scanError.set(null);
    this.scanSuccess.set(null);
    this.itemService.bulkCreateItems(items).subscribe({
      next: (res) => {
        this.scanBusy.set(false);
        this.scanSuccess.set(`¡Listo! Se importaron ${res.imported} títulos a tu biblioteca.`);
        this.scanImportText.set('');
        this.itemService.showAllItems();
      },
      error: () => {
        this.scanBusy.set(false);
        this.scanError.set('No se pudieron importar los títulos. Revisa el formato e inténtalo de nuevo.');
      },
    });
  }

  private parseScanLines(raw: string): CreateMediaItem[] {
    const lines = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    const result: CreateMediaItem[] = [];
    for (const line of lines.slice(0, 100)) {
      const parts = line.split('|').map((p) => p.trim()).filter(Boolean);
      let title = '';
      let chapter = 0;
      let sourceUrl: string | null = null;

      for (const part of parts) {
        if (/^https?:\/\//i.test(part)) {
          sourceUrl = part;
        } else if (/^\d+$/.test(part)) {
          chapter = Number(part);
        } else if (!title) {
          title = part;
        }
      }

      if (!title && sourceUrl) {
        try {
          const slug = new URL(sourceUrl).pathname.split('/').filter(Boolean).pop() ?? '';
          title = slug.replace(/[-_]+/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()).trim();
        } catch { /* ignore invalid url */ }
      }

      if (title) {
        result.push({
          title: title.slice(0, 500),
          type: 'manhwa',
          status: chapter > 0 ? 'en_curso' : 'pendiente',
          current_chapter: chapter,
          source_url: sourceUrl,
        });
      }
    }
    return result;
  }

  private onAddDialogClosed(): void {
    this.addDialogRef = null;
    this.selectedCatalog.set(null);
    this.draftTitle.set('');
    this.draftCoverUrl.set('');
    this.draftSourceUrl.set(null);
    this.draftChapter.set(0);
    this.failedPreviewUrl.set('');
    this.clearPastedCover();
    this.createError.set(null);
  }

  protected onDialogPaste(event: ClipboardEvent): void {
    const items = event.clipboardData?.items;
    if (!items) return;
    for (const item of Array.from(items)) {
      if (!item.type.startsWith('image/')) continue;
      const file = item.getAsFile();
      if (!file) continue;
      event.preventDefault();
      if (file.size > 5 * 1024 * 1024 || !['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
        this.createError.set('La imagen pegada debe ser JPG, PNG o WebP de hasta 5 MB.');
        return;
      }
      this.clearPastedCover();
      this.pastedCoverFile.set(file);
      this.pastedPreviewUrl.set(URL.createObjectURL(file));
      this.createError.set(null);
      return;
    }
  }

  protected clearPastedCover(): void {
    const prev = this.pastedPreviewUrl();
    if (prev) URL.revokeObjectURL(prev);
    this.pastedPreviewUrl.set(null);
    this.pastedCoverFile.set(null);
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
    const selectedFile = image instanceof File && image.size > 0 ? image : null;
    const coverFile = selectedFile ?? this.pastedCoverFile();
    if (coverFile && (coverFile.size > 5 * 1024 * 1024 || !['image/jpeg', 'image/png', 'image/webp'].includes(coverFile.type))) {
      this.createError.set('Selecciona una portada JPG, PNG o WebP de hasta 5 MB.');
      return;
    }
    const currentChapterRaw = Number(data.get('current_chapter') ?? 0);
    const currentChapter = Number.isInteger(currentChapterRaw) && currentChapterRaw >= 0 ? currentChapterRaw : 0;
    const item: CreateMediaItem = {
      title: String(data.get('title') ?? '').trim(),
      type: String(data.get('type') ?? 'manhwa') as CreateMediaItem['type'],
      status: 'pendiente',
      current_chapter: currentChapter,
      ...(selected ? {
        synopsis: selected.synopsis,
        total_chapters: selected.total_chapters && selected.total_chapters > 0 ? selected.total_chapters : null,
        source_url: selected.source_url,
        external_id: String(selected.id),
        external_source: selected.provider,
      } : {
        source_url: this.draftSourceUrl(),
      }),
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
