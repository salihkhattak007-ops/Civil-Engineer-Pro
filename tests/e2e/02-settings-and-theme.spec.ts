import { test, expect } from '@playwright/test';

test.describe('E2E: Settings and Theme Switching', () => {
  test('Toggles High-Contrast Blueprint mode and Dark Drafting theme via floating panel', async ({
    page,
  }) => {
    await page.goto('/');

    // Navigate to Settings (25)
    await page.getByRole('button', { name: /Settings\s+25/i }).click();
    const header = page.getByRole('banner');
    await expect(header.getByText('Settings', { exact: true })).toBeVisible();
    await expect(header.getByText('25', { exact: true })).toBeVisible();

    // Verify floating theme panel exists
    const floatingPanel = page.getByRole('region', { name: /Theme Mode Floating Switcher/i });
    await expect(floatingPanel).toBeVisible();

    // Switch to High-Contrast Blueprint Mode
    const blueprintBtn = floatingPanel.getByRole('button', { name: /Blueprint Mode/i });
    await blueprintBtn.click();

    // Verify document root contains blueprint-mode class
    const hasBlueprintClass = await page.evaluate(() =>
      document.documentElement.classList.contains('blueprint-mode')
    );
    expect(hasBlueprintClass).toBe(true);

    // Verify localStorage persistence
    const savedMode = await page.evaluate(() => localStorage.getItem('cep_blueprint_mode'));
    const savedThemeClass = await page.evaluate(() => localStorage.getItem('cep_theme_class'));
    expect(savedMode).toBe('true');
    expect(savedThemeClass).toBe('blueprint-mode');

    // Reload and confirm blueprint-mode persists across sessions
    await page.reload();
    await expect(page.getByRole('banner')).toBeVisible();
    const persistedAfterReload = await page.evaluate(() =>
      document.documentElement.classList.contains('blueprint-mode')
    );
    expect(persistedAfterReload).toBe(true);

    // Navigate back to Settings and switch back to Default / Dark Theme
    await page.getByRole('button', { name: /Settings\s+25/i }).click();
    const darkBtn = page
      .getByRole('region', { name: /Theme Mode Floating Switcher/i })
      .getByRole('button', { name: /Dark Theme/i });
    await darkBtn.click();

    const hasBlueprintClassAfter = await page.evaluate(() =>
      document.documentElement.classList.contains('blueprint-mode')
    );
    expect(hasBlueprintClassAfter).toBe(false);

    const savedModeAfter = await page.evaluate(() => localStorage.getItem('cep_blueprint_mode'));
    const savedThemeClassAfter = await page.evaluate(() => localStorage.getItem('cep_theme_class'));
    expect(savedModeAfter).toBe('false');
    expect(savedThemeClassAfter).toBe('default');
  });

  test('Toggles Unit System in top ribbon and updates global engineering state', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /Command Dashboard/i })).toBeVisible({
      timeout: 15000,
    });

    // Initial unit toggle button is SI
    const unitButton = page.getByRole('button', { name: /Switch units/i });
    await expect(unitButton).toBeVisible();
    await expect(unitButton).toHaveText('SI');

    // Click to switch to Imperial
    await unitButton.click();
    await expect(unitButton).toHaveText('Imperial');

    // Click to switch back to SI
    await unitButton.click();
    await expect(unitButton).toHaveText('SI');
  });

  test('Toggles between Default UI and .blueprint-mode smoothly from the top-right toolbar and persists across reload', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /Command Dashboard/i })).toBeVisible({
      timeout: 15000,
    });

    const header = page.getByRole('banner');
    const toggleBtn = header.getByTestId('blueprint-mode-toggle');
    await expect(toggleBtn).toBeVisible();
    await expect(toggleBtn).toHaveAttribute('aria-pressed', 'false');
    await expect(toggleBtn).toHaveAttribute('data-theme-class', 'default');

    // Confirm toggle sits in the right-hand half of the top toolbar
    const headerBox = await header.boundingBox();
    const toggleBox = await toggleBtn.boundingBox();
    expect(headerBox).not.toBeNull();
    expect(toggleBox).not.toBeNull();
    expect(toggleBox!.x).toBeGreaterThan(headerBox!.x + headerBox!.width * 0.5);

    // Click to activate .blueprint-mode
    await toggleBtn.click();
    await expect(toggleBtn).toHaveAttribute('aria-pressed', 'true');
    await expect(toggleBtn).toHaveAttribute('data-theme-class', 'blueprint-mode');
    await expect(page.getByTestId('command-palette-toast')).toContainText(/Blueprint Mode enabled/i);

    const blueprintState = await page.evaluate(() => ({
      hasBlueprint: document.documentElement.classList.contains('blueprint-mode'),
      hasDefault: document.documentElement.classList.contains('default'),
      canvasVar: getComputedStyle(document.documentElement).getPropertyValue('--cep-canvas').trim(),
      storedClass: localStorage.getItem('cep_theme_class'),
      storedLegacy: localStorage.getItem('cep_blueprint_mode'),
    }));
    expect(blueprintState.hasBlueprint).toBe(true);
    expect(blueprintState.hasDefault).toBe(false);
    expect(blueprintState.canvasVar.toLowerCase()).toBe('#020e1f');
    expect(blueprintState.storedClass).toBe('blueprint-mode');
    expect(blueprintState.storedLegacy).toBe('true');

    // Reload and verify .blueprint-mode persists across sessions
    await page.reload();
    await expect(header.getByTestId('blueprint-mode-toggle')).toHaveAttribute('aria-pressed', 'true');
    const persisted = await page.evaluate(() => ({
      hasBlueprint: document.documentElement.classList.contains('blueprint-mode'),
      canvasVar: getComputedStyle(document.documentElement).getPropertyValue('--cep-canvas').trim(),
    }));
    expect(persisted.hasBlueprint).toBe(true);
    expect(persisted.canvasVar.toLowerCase()).toBe('#020e1f');

    // Toggle back to Default UI
    await header.getByTestId('blueprint-mode-toggle').click();
    await expect(header.getByTestId('blueprint-mode-toggle')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.getByTestId('command-palette-toast')).toContainText(/Default UI theme restored/i);

    const restoredState = await page.evaluate(() => ({
      hasBlueprint: document.documentElement.classList.contains('blueprint-mode'),
      hasDefault: document.documentElement.classList.contains('default'),
      storedClass: localStorage.getItem('cep_theme_class'),
    }));
    expect(restoredState.hasBlueprint).toBe(false);
    expect(restoredState.hasDefault).toBe(true);
    expect(restoredState.storedClass).toBe('default');
  });
});
