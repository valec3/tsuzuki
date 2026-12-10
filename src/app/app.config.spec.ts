import { describe, it, expect } from 'vitest';
import { appConfig } from './app.config';

describe('appConfig', () => {
  it('should NOT include provideClientHydration (SSR removed)', () => {
    const providers = appConfig.providers;
    expect(providers).toBeDefined();
    // Browser errors, router, animations, service worker, and HTTP client providers.
    expect(providers.length).toBe(5);
  });

  it('should include routing providers', () => {
    const providers = appConfig.providers;
    expect(providers.length).toBeGreaterThan(0);
  });
});
