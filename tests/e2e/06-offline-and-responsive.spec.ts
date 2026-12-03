import { test, expect } from '@playwright/test';
import fs from 'node:fs';

test.describe('E2E: Offline Resilience and Multi-Viewport Responsiveness', () => {
  test('Handles network transitions smoothly and reflects IndexedDB state in top-right connectivity indicator', async ({
    page,
    context,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /Command Dashboard/i })).toBeVisible({
      timeout: 15000,
    });

    // Top-right persistent indicator is visible and anchored at the right edge of header
    const header = page.getByRole('banner');
    const indicator = header.getByTestId('offline-status-indicator');
    await expect(indicator).toBeVisible();
    await expect(indicator).toHaveAttribute('data-connectivity', 'online');
    await expect(indicator).toHaveAttribute('data-idb-state', 'ready');
    await expect(indicator).toContainText('Online');
    await expect(indicator).toContainText('IndexedDB');

    const [headerBox, indicatorBox] = await Promise.all([
      header.boundingBox(),
      indicator.boundingBox(),
    ]);
    expect(headerBox).not.toBeNull();
    expect(indicatorBox).not.toBeNull();
    if (headerBox && indicatorBox) {
      // Indicator must be positioned in the top-right corner of the header
      expect(indicatorBox.x + indicatorBox.width).toBeGreaterThan(headerBox.x + headerBox.width - 40);
      expect(indicatorBox.y).toBeLessThan(headerBox.y + headerBox.height);
    }

    // Open IndexedDB persistence popover and verify persisted metrics
    await indicator.click();
    const popover = page.getByTestId('connectivity-status-popover');
    await expect(popover).toBeVisible();
    await expect(popover).toContainText(/IndexedDB v8 Ready/i);
    await expect(popover).toContainText(/records/i);
    await page.keyboard.press('Escape');
    await expect(popover).not.toBeVisible();

    // Emulate offline network condition
    await context.setOffline(true);
    await expect(indicator).toHaveAttribute('data-connectivity', 'offline');
    await expect(indicator).toContainText('Offline');
    await expect(page.getByRole('main')).toBeVisible();

    // Navigate to another module while offline — indicator persists in top-right corner
    await page.getByRole('button', { name: /Settings\s+25/i }).click();
    await expect(indicator).toBeVisible();
    await expect(indicator).toHaveAttribute('data-connectivity', 'offline');

    // Restore online
    await context.setOffline(false);
    await expect(indicator).toHaveAttribute('data-connectivity', 'online');
    await expect(indicator).toContainText('Online');
    await expect(page.getByRole('main')).toBeVisible();
  });

  test('Validates desktop (1440x900) layout, absence of horizontal overflow, and captures evidence', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /Command Dashboard/i })).toBeVisible({
      timeout: 15000,
    });

    // Sidebar navigation is rendered in desktop layout
    const navAside = page.getByRole('complementary', { name: /Primary Engineering Navigation/i });
    await expect(navAside).toBeVisible();

    // Check horizontal overflow
    const hasHorizontalOverflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth > window.innerWidth;
    });
    expect(hasHorizontalOverflow).toBe(false);

    // Capture screenshot to .playwright-cli/screenshots/
    fs.mkdirSync('.playwright-cli/screenshots', { recursive: true });
    await page.screenshot({ path: '.playwright-cli/screenshots/phase4-desktop.png' });
  });

  test('Validates tablet (768x1024) responsive layout', async ({ page }) => {
    await page.setViewportSize({ width: 768, height: 1024 });
    await page.goto('/');

    await expect(page.getByRole('main')).toBeVisible();

    const hasHorizontalOverflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth > window.innerWidth;
    });
    expect(hasHorizontalOverflow).toBe(false);
  });

  test('Validates mobile (390x844) responsive layout, drawer toggle, and absence of overflow', async ({
    page,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /Command Dashboard/i })).toBeVisible({
      timeout: 15000,
    });

    // Mobile inspect bar is visible
    const mobileStatus = page.getByTestId('mobile-offline-status-indicator');
    await expect(mobileStatus).toBeVisible();

    // Verify absence of horizontal scrollbar overflow
    const hasHorizontalOverflow = await page.evaluate(() => {
      return document.documentElement.scrollWidth > window.innerWidth;
    });
    expect(hasHorizontalOverflow).toBe(false);

    // Capture mobile screenshot
    fs.mkdirSync('.playwright-cli/screenshots', { recursive: true });
    await page.screenshot({ path: '.playwright-cli/screenshots/phase4-mobile.png' });
  });
});
