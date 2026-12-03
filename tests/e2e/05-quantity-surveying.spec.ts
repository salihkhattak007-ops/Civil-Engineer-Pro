import { test, expect } from '@playwright/test';

test.describe('E2E: Quantity Surveying and BOQ Workflows', () => {
  test('Creates a BOQ line item and recalculates total valuation', async ({ page }) => {
    await page.goto('/');

    // Navigate to Quantity Surveying (04)
    await page.getByRole('button', { name: /Quantity Surveying\s+04/i }).click();
    const header = page.getByRole('banner');
    await expect(header.getByText('Quantity Surveying', { exact: true })).toBeVisible();
    await expect(header.getByText('04', { exact: true })).toBeVisible();

    // Verify BOQ header is visible
    await expect(page.getByText(/Bill of Quantities/i).first()).toBeVisible();

    // Click "Add BOQ Item"
    const addBtn = page.getByRole('button', { name: /Add BOQ Item/i }).first();
    await expect(addBtn).toBeVisible();
    await addBtn.click();

    // Dialog opens
    const dialog = page.getByRole('dialog', { name: /Add BOQ Line Item/i });
    await expect(dialog).toBeVisible();

    const timestamp = Date.now().toString().slice(-4);
    const itemDesc = `High-Performance Polymer Concrete C40/50 - Batch ${timestamp}`;

    // Fill form
    await page.locator('#boq-form-item-no').fill(`99.${timestamp}`);
    await page.locator('#boq-form-category').fill('Concrete Structures');
    await page.locator('#boq-form-description').fill(itemDesc);
    await page.locator('#boq-form-unit').fill('m³');
    await page.locator('#boq-form-qty').fill('50');
    await page.locator('#boq-form-rate').fill('32000');

    // Submit form
    const saveBtn = dialog.getByRole('button', { name: /Save BOQ Item/i });
    await saveBtn.click();

    // Modal closes
    await expect(dialog).not.toBeVisible();

    // The newly created BOQ item is rendered in the table
    await expect(page.getByRole('table').getByText(itemDesc)).toBeVisible();

    // Detail panel displays the selected item breakdown
    await expect(page.getByText('50 m³ × 32,000')).toBeVisible();
  });
});
