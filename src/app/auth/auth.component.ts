import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { AuthService } from '../services/auth.service';

@Component({
  selector: 'app-auth',
  imports: [FormsModule],
  template: `
    <main class="auth-shell">
      <section class="auth-card" aria-labelledby="auth-title">
        <h1 id="auth-title">Tsuzuki</h1>
        <p>{{ registering() ? 'Crea tu biblioteca personal' : 'Inicia sesión en tu biblioteca' }}</p>
        <form (ngSubmit)="submit()">
          @if (registering()) {
            <label for="name">Nombre</label>
            <input id="name" name="name" [(ngModel)]="name" autocomplete="name" required maxlength="100" />
          }
          <label for="email">Correo electrónico</label>
          <input id="email" name="email" [(ngModel)]="email" type="email" autocomplete="email" required />
          <label for="password">Contraseña</label>
          <input id="password" name="password" [(ngModel)]="password" type="password" [autocomplete]="registering() ? 'new-password' : 'current-password'" minlength="8" required />
          @if (error()) { <p class="error" role="alert">{{ error() }}</p> }
          <button type="submit" [disabled]="busy()">{{ busy() ? 'Procesando…' : registering() ? 'Crear cuenta' : 'Iniciar sesión' }}</button>
        </form>
        @if (registering()) {
          <p class="notice">Los correos no se verifican. No hay recuperación de contraseña; guárdala en un lugar seguro.</p>
        }
        <button class="toggle" type="button" (click)="toggle()">
          {{ registering() ? '¿Ya tienes cuenta? Inicia sesión' : '¿No tienes cuenta? Regístrate' }}
        </button>
      </section>
    </main>
  `,
  styles: [`
    :host { display:block; min-height:100vh; background:#0d1015; color:#e9e6df; }
    .auth-shell { min-height:100vh; display:grid; place-items:center; padding:1rem; }
    .auth-card { width:min(100%, 26rem); padding:2rem; border:1px solid #4f4638; border-top:3px solid #806bdf; border-radius:.65rem; background:#1a1e23; box-shadow:0 20px 60px #0007; }
    h1 { margin:0; color:#e9c176; font-family:'Playfair Display',Georgia,serif; } form { display:grid; gap:.65rem; margin-top:1.5rem; }
    input { padding:.75rem; border:1px solid #55504b; border-radius:.4rem; background:#101318; color:inherit; font:inherit; }
    button { min-height:2.8rem; border:1px solid #b89c68; border-radius:.4rem; background:#e9c176; color:#211b12; font:inherit; font-weight:700; cursor:pointer; }
    button:focus-visible, input:focus-visible { outline:3px solid #f1d89f; outline-offset:2px; }
    input:-webkit-autofill, input:-webkit-autofill:hover, input:-webkit-autofill:focus {
      -webkit-box-shadow: 0 0 0 1000px #101318 inset;
      -webkit-text-fill-color: #f3eee5;
      caret-color: #f3eee5;
    }
    button:disabled { opacity:.65; cursor:wait; }
    .toggle { width:100%; margin-top:1rem; background:transparent; color:#f0ce88; border-color:#b89c68; }
    .toggle:hover { background:#292923; color:#fff0cd; }
    .notice { font-size:.88rem; color:#c9c2b5; } .error { color:#ffb3ae; }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AuthComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  protected readonly registering = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected name = '';
  protected email = '';
  protected password = '';

  constructor() {
    void this.auth.loadSession().then((user) => { if (user) void this.router.navigateByUrl('/'); });
  }

  protected toggle(): void { this.registering.update((value) => !value); this.error.set(null); }
  protected submit(): void {
    this.busy.set(true); this.error.set(null);
    const request = this.registering()
      ? this.auth.signUp(this.name.trim(), this.email.trim(), this.password)
      : this.auth.signIn(this.email.trim(), this.password);
    request.subscribe({
      next: () => {
        void this.auth.acceptLogin().then((accepted) => {
          if (!accepted) {
            this.error.set('No se pudo confirmar la sesión. Inténtalo de nuevo.');
            this.busy.set(false);
          }
        });
      },
      error: (response: { error?: { message?: string }; message?: string }) => {
        this.error.set(response.error?.message ?? response.message ?? 'No se pudo autenticar. Revisa tus datos.');
        this.busy.set(false);
      },
    });
  }
}
