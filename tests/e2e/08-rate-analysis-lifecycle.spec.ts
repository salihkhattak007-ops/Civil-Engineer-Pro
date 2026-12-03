import { test, expect } from '@playwright/test';

test.describe('E2E: Phase 5D Rate Analysis & NSI Hardening Lifecycle', () => {
  test('Enforces RBAC separation of duties, calculations, approval workflow, and immutable revisions', async ({
    page,
  }) => {
    const uniqueSuffix = Date.now().toString().slice(-4);
    const itemNo = `NSI-E2E-${uniqueSuffix}`;
    const descV1 = `E2E Polymer Concrete Joint ${uniqueSuffix}`;
    const descV2 = `E2E Polymer Concrete Joint ${uniqueSuffix} Rev2`;

    await page.goto('/');

    // 1. Switch active operator to Quantity Surveyor in Settings (25)
    await page.getByRole('button', { name: /Settings\s+25/i }).click();
    const header = page.getByRole('banner');
    await expect(header.getByText('Settings', { exact: true })).toBeVisible();
    await expect(header.getByText('25', { exact: true })).toBeVisible();
    const userSelect = page.locator('select').filter({ hasText: 'Ayesha Siddiqui' });
    await expect(userSelect).toBeVisible();
    await userSelect.selectOption('user-qs-01');
    await expect(page.getByText('Senior Quantity Surveyor').first()).toBeVisible();

    // 2. Navigate to Quantity Surveying (04) -> Rate Analysis & NSI Management tab
    await page.getByRole('button', { name: /Quantity Surveying\s+04/i }).click();
    await expect(header.getByText('Quantity Surveying', { exact: true })).toBeVisible();
    await expect(header.getByText('04', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: /Rate Analysis & NSI Management/i }).click();

    // 3. Create new Rate Analysis as Quantity Surveyor
    await page.getByRole('button', { name: /New Rate Analysis/i }).click();
    const editorDialog = page.getByRole('dialog', { name: /Rate Analysis Editor/i });
    await expect(editorDialog).toBeVisible();

    await editorDialog.locator('#ra-form-item-no').fill(itemNo);
    await editorDialog.locator('#ra-form-description').fill(descV1);
    await editorDialog
      .locator('#ra-form-justification')
      .fill('Verified supplier quotation Q-E2E-2025.');

    // Default resources: 4500 + 1500 = 6000; default components: +15% (900) + 5% (300) = 7200
    await expect(editorDialog.getByText(/7,200\s+PKR\s*\/\s*m²/i)).toBeVisible();

    // Add an explicit Deduction component of 200 -> 7,000
    await editorDialog.getByRole('button', { name: /Add Component/i }).click();
    const compRows = editorDialog.locator('select:has(option[value="deduction"])');
    await compRows.last().selectOption('deduction');
    const typeSelects = editorDialog.locator('select:has(option[value="fixed"])');
    await typeSelects.last().selectOption('fixed');
    const compValueInputs = editorDialog.locator('input[placeholder="Value"]');
    await compValueInputs.last().fill('200');

    await expect(editorDialog.getByText(/\+1200\s*\/\s*-200/)).toBeVisible();
    await expect(editorDialog.getByText(/7,000\s+PKR\s*\/\s*m²/i)).toBeVisible();

    // Save Draft Rate Analysis
    await editorDialog.getByRole('button', { name: /Save Rate Analysis/i }).click();
    await expect(editorDialog).not.toBeVisible();

    // Verify saved row and inspector status
    await expect(page.getByRole('table').getByText(descV1)).toBeVisible();
    await expect(page.getByText('7,000 PKR').first()).toBeVisible();

    // 4. Submit for Review as Quantity Surveyor
    await page.getByRole('button', { name: /Submit for Review/i }).click();
    await expect(page.getByText(/Submitted Rate Analysis/i)).toBeVisible();

    // RBAC check: Quantity Surveyor must NOT see Approve Rate or Reject Rate buttons
    await expect(page.getByRole('button', { name: /Approve Rate/i })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /Reject Rate/i })).toHaveCount(0);

    // 5. Switch active operator to Principal Engineer for independent approval
    await page.getByRole('button', { name: /Settings\s+25/i }).click();
    await expect(header.getByText('Settings', { exact: true })).toBeVisible();
    await expect(header.getByText('25', { exact: true })).toBeVisible();
    const userSelectPe = page.locator('select').filter({ hasText: 'Engr. Tariq Mahmood' });
    await userSelectPe.selectOption('user-principal-01');
    await expect(page.getByText('Principal Civil Engineer').first()).toBeVisible();

    // Return to Quantity Surveying -> Rate Analysis & NSI Management
    await page.getByRole('button', { name: /Quantity Surveying\s+04/i }).click();
    await page.getByRole('button', { name: /Rate Analysis & NSI Management/i }).click();
    await page.getByRole('table').getByText(descV1).click();

    // 6. Approve Rate with mandatory notes
    const approveBtn = page.getByRole('button', { name: /Approve Rate/i });
    await expect(approveBtn).toBeVisible();
    await approveBtn.click();

    const reviewDialog = page.getByRole('dialog', { name: /Rate Analysis Review Decision/i });
    await expect(reviewDialog).toBeVisible();
    await reviewDialog
      .locator('#ra-review-notes')
      .fill('Approved after verifying market quotation Q-E2E-2025.');
    await reviewDialog.getByRole('button', { name: /Confirm Approval/i }).click();
    await expect(reviewDialog).not.toBeVisible();

    // Verify Approved status and that Delete Rate Analysis is NOT available on Approved record
    await expect(page.getByText(/Approved by Engr\. Tariq Mahmood/i)).toBeVisible();
    await expect(page.getByRole('button', { name: /Delete Rate Analysis/i })).toHaveCount(0);

    // 7. Create New Revision (v2) from Approved v1 -> both v1 and v2 exist immutably
    await page.getByRole('button', { name: /Create New Revision \(v2\)/i }).click();
    await expect(editorDialog).toBeVisible();
    await editorDialog.locator('#ra-form-description').fill(descV2);
    await editorDialog.getByRole('button', { name: /Save Rate Analysis/i }).click();
    await expect(editorDialog).not.toBeVisible();

    const table = page.getByRole('table');
    await expect(table.getByText(descV1, { exact: true })).toBeVisible();
    await expect(table.getByText(descV2, { exact: true })).toBeVisible();
    await expect(table.getByText(/\(Rev v1\)/i).first()).toBeVisible();
    await expect(table.getByText(/\(Rev v2\)/i).first()).toBeVisible();
  });
});
