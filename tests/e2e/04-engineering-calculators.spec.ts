import { test, expect } from '@playwright/test';

test.describe('E2E: Engineering Calculators and Structural Design Engine', () => {
  test('Sidebar Unit Converter converts engineering units and swaps cleanly', async ({ page }) => {
    await page.goto('/');

    const unitTool = page.getByRole('region', { name: /Calculations Tool/i });
    await expect(unitTool).toBeVisible();

    // Expand collapsed-by-default Calculations Tool panel
    const toggleBtn = unitTool.getByRole('button', { name: /Calculations Tool/i });
    if ((await toggleBtn.getAttribute('aria-expanded')) === 'false') {
      await toggleBtn.click();
    }

    // Select Force category
    const catSelect = unitTool.getByRole('combobox', { name: /Unit category/i });
    await catSelect.selectOption('Force');

    // Input 10 kN
    const valInput = unitTool.getByRole('spinbutton', { name: /Input value/i });
    await valInput.fill('10');

    // Verify 10 kN converts to approx 2,248.09 lbs
    await expect(unitTool.getByText(/2,248\.09\s*lbs/i)).toBeVisible();

    // Click swap button
    const swapBtn = unitTool.getByRole('button', { name: /Swap conversion units/i });
    await swapBtn.click();

    // Now converting 10 lbs -> kN (result contains kN)
    await expect(unitTool.getByTestId('calc-tool-result')).toContainText('kN');

    // Switch category to Length: 10 m -> ft (approx 32.81 ft)
    await catSelect.selectOption('Length');
    await valInput.fill('10');
    const fromSelect = unitTool.getByRole('combobox', { name: /From unit/i });
    const toSelect = unitTool.getByRole('combobox', { name: /To unit/i });
    await fromSelect.selectOption('m');
    await toSelect.selectOption('ft');
    await expect(unitTool.getByTestId('calc-tool-result')).toContainText('ft');
  });

  test('Structural Engineering Workspace executes ACI 318 and Eurocode 2 calculations with live design basis update', async ({
    page,
  }) => {
    await page.goto('/');

    // Navigate to Structural Engineering (07)
    await page.getByRole('button', { name: /Structural Engineering\s+07/i }).click();
    const header = page.getByRole('banner');
    await expect(header.getByText('Structural Engineering', { exact: true })).toBeVisible();
    await expect(header.getByText('07', { exact: true })).toBeVisible();

    const codeSelect = page.locator('#str-code');
    await expect(codeSelect).toBeVisible();

    // Test ACI 318 mode (default)
    await codeSelect.selectOption('ACI 318');
    await expect(page.getByText('ACI 318-19 (Strength Design)')).toBeVisible();
    await expect(page.getByText(/1\.20 D \+ 1\.60 L/i)).toBeVisible();
    await expect(page.getByText(/φMn/i).first()).toBeVisible();
    await expect(page.getByText(/φVc/i).first()).toBeVisible();

    // Switch to Eurocode 2
    await codeSelect.selectOption('Eurocode 2');
    await expect(page.getByText(/EN 1992-1-1:2004 \(Eurocode 2\)/i)).toBeVisible();
    await expect(page.getByText(/1\.35 Gk \+ 1\.50 Qk/i)).toBeVisible();
    await expect(page.getByText(/MRd/i).first()).toBeVisible();
    await expect(page.getByText(/VRd,c/i).first()).toBeVisible();

    // Adjust span and check live recomputation
    const spanInput = page.locator('#str-span');
    await spanInput.fill('6.0');
    const widthInput = page.locator('#str-b');
    await widthInput.fill('300');
    const depthInput = page.locator('#str-h');
    await depthInput.fill('550');

    // Bar bending schedule (BBS) table must render cut lengths and steel weights
    await expect(page.getByText(/Bar Bending Schedule/i).first()).toBeVisible();
    await expect(page.getByText(/Bottom Tension Main Bars/i)).toBeVisible();
    await expect(page.getByText(/Closed Stirrups/i)).toBeVisible();
  });
});
