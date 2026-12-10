import { Injectable, inject, signal } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable, firstValueFrom } from 'rxjs';
import { Router } from '@angular/router';

export interface AuthUser { id: string; name: string; email: string; role: string }
export interface RegistrationSettings { registrations_open: number; max_users: number; registered_users: number }

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly router = inject(Router);
  readonly user = signal<AuthUser | null>(null);
  readonly sessionChecked = signal(false);

  async loadSession(force = false): Promise<AuthUser | null> {
    if (this.sessionChecked() && !force) return this.user();
    try {
      const user = await firstValueFrom(this.http.get<AuthUser>('/api/session'));
      this.user.set(user);
      return user;
    } catch {
      this.user.set(null);
      return null;
    } finally {
      this.sessionChecked.set(true);
    }
  }

  signIn(email: string, password: string): Observable<AuthUser> {
    return this.http.post<AuthUser>('/api/auth/sign-in/email', { email, password });
  }

  signUp(name: string, email: string, password: string): Observable<AuthUser> {
    return this.http.post<AuthUser>('/api/auth/sign-up/email', { name, email, password });
  }

  async acceptLogin(): Promise<boolean> {
    if (!await this.loadSession(true)) return false;
    await this.router.navigateByUrl('/');
    return true;
  }

  async signOut(): Promise<void> {
    try { await firstValueFrom(this.http.post('/api/auth/sign-out', {})); } catch {
      // Expired sessions are already signed out from the server's perspective.
    } finally {
      this.user.set(null);
      await this.router.navigateByUrl('/login');
    }
  }
}
