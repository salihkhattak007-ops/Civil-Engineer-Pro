import { test, expect } from '@playwright/test';

test.describe('E2E: Runtime Error Detection and API Security Monitoring', () => {
  test('Monitors network responses and verifies zero secret leakage on API routes', async ({
    page,
    request,
  }) => {
    // 1. Check /api/health
    const healthRes = await request.get('/api/health');
    expect(healthRes.status()).toBe(200);
    const healthJson = await healthRes.json();
    expect(healthJson.ok).toBe(true);
    expect(healthJson.service).toContain('CIVIL ENGINEER PRO');

    // 2. Check /api/ai/providers
    const provRes = await request.get('/api/ai/providers');
    expect(provRes.status()).toBe(200);
    const provJson = await provRes.json();
    expect(provJson.ok).toBe(true);
    const geminiProv = provJson.providers.find((p: { id: string }) => p.id === 'gemini');
    expect(geminiProv).toBeDefined();
    expect(geminiProv.defaultModel).toBe('gemini-4-hydrogen');
    expect(geminiProv.fallbackModel).toBe('gemini-3.1-flash-lite');

    // Verify no secret leak in JSON stringification
    const provStr = JSON.stringify(provJson);
    expect(provStr).not.toContain('AIzaSy');
    expect(geminiProv).not.toHaveProperty('apiKey');
    expect(geminiProv).not.toHaveProperty('secret');

    // 3. Check /api/maps/config
    const mapsRes = await request.get('/api/maps/config');
    expect(mapsRes.status()).toBe(200);
    const mapsJson = await mapsRes.json();
    expect(mapsJson.enabled).toBe(false);
    expect(mapsJson.configured).toBe(false);
    expect(mapsJson.provider).toBe('local-wgs84-vector');

    // 4. Live page navigation with request monitoring
    const failedApiRequests: string[] = [];
    page.on('response', (response) => {
      const url = response.url();
      if (url.includes('/api/') && response.status() >= 400) {
        failedApiRequests.push(`${response.status()} ${url}`);
      }
    });

    await page.goto('/');
    await page.getByRole('button', { name: /AI Center\s+21/i }).click();
    const header = page.getByRole('banner');
    await expect(header.getByText('AI Center', { exact: true })).toBeVisible();
    await expect(header.getByText('21', { exact: true })).toBeVisible();

    expect(failedApiRequests).toHaveLength(0);
  });
});
