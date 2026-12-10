import { describe, expect, it } from 'vitest';
import app from './index';

describe('Authentication endpoints', () => {
  it('keeps the health endpoint public', async () => {
    const res = await app.request('/api/health');
    expect(res.status).toBe(200);
  });
});
