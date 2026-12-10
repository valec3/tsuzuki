import { Routes } from '@angular/router';
import { inject } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from './services/auth.service';

const requireSession = async () => {
  const auth = inject(AuthService);
  const router = inject(Router);
  return await auth.loadSession() ? true : router.createUrlTree(['/login']);
};

export const routes: Routes = [
  {
    path: 'login',
    loadComponent: () => import('./auth/auth.component').then((m) => m.AuthComponent),
  },
  {
    path: 'items/:id',
    canActivate: [requireSession],
    loadComponent: () => import('./items/item-detail.component').then((m) => m.ItemDetailComponent),
  },
  {
    path: '',
    canActivate: [requireSession],
    loadComponent: () =>
      import('./home/home.component').then((m) => m.HomeComponent),
  },
  {
    path: '**',
    redirectTo: '',
  },
];
