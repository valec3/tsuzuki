import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';

export interface BackupResponse {
  version: number;
  exported_at: string;
  user: { id: string; email: string };
  items: unknown[];
  progress_history: unknown[];
}

export interface ImportResult {
  imported: boolean;
  items_count: number;
  history_count: number;
}

@Injectable({ providedIn: 'root' })
export class BackupService {
  private readonly http = inject(HttpClient);

  exportBackup(): Observable<BackupResponse> {
    return this.http.get<BackupResponse>('/api/backup/export');
  }

  importBackup(backupData: unknown): Observable<ImportResult> {
    return this.http.post<ImportResult>('/api/backup/import', backupData);
  }

  downloadBackupFile(): void {
    this.exportBackup().subscribe({
      next: (data) => {
        const json = JSON.stringify(data, null, 2);
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        const date = new Date().toISOString().split('T')[0];
        a.href = url;
        a.download = `tsuzuki-backup-${date}.json`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
      },
    });
  }
}
