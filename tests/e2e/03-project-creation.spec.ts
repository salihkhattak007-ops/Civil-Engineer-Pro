import { test, expect } from '@playwright/test';

test.describe('E2E: Project Creation and Management', () => {
  test('Creates a new engineering project and selects it as active project', async ({ page }) => {
    await page.goto('/');

    // Navigate to Projects module (02)
    await page.getByRole('button', { name: /Projects\s+02/i }).click();
    const header = page.getByRole('banner');
    await expect(header.getByText('Projects', { exact: true })).toBeVisible();
    await expect(header.getByText('02', { exact: true })).toBeVisible();

    // Click "New Project" button
    const newProjBtn = page.getByRole('button', { name: /New Project/i });
    await expect(newProjBtn).toBeVisible();
    await newProjBtn.click();

    // Modal dialog opens
    const dialog = page.getByRole('dialog', { name: /Create Engineering Project/i });
    await expect(dialog).toBeVisible();

    const timestamp = Date.now().toString().slice(-4);
    const testProjectName = `E2E Bridge Validation Package ${timestamp}`;
    const testClient = `National Highway Authority E2E ${timestamp}`;
    const testConsultant = `Alpine Structural Consultants ${timestamp}`;
    const testContractor = `Indus Heavy Civil ${timestamp}`;
    const testLocation = `Station KM 142+500`;

    // Fill form fields including Consultant, Contractor, Start Date, and Finish Date
    await dialog.getByPlaceholder(/Northern Bypass/i).fill(testProjectName);
    await dialog.getByPlaceholder(/Highway Authority/i).fill(testClient);
    await dialog.getByLabel(/^Consultant$/i).fill(testConsultant);
    await dialog.getByLabel(/^Contractor$/i).fill(testContractor);
    await dialog.getByPlaceholder(/Islamabad/i).fill(testLocation);
    await dialog.getByLabel(/Start Date/i).fill('2026-04-15');
    await dialog.getByLabel(/Finish Date/i).fill('2027-10-30');
    await expect(dialog.getByText(/Schedule Duration:/i)).toBeVisible();

    // Submit form
    const createBtn = dialog.getByRole('button', { name: /Create Project/i });
    await createBtn.click();

    // Modal should close
    await expect(dialog).not.toBeVisible();

    // Project should now appear in the projects table
    await expect(page.getByRole('table').getByText(testProjectName)).toBeVisible();

    // Overview & Stakeholders should show Consultant, Start Date, and Finish Date
    await expect(page.getByText(testConsultant)).toBeVisible();
    await expect(page.getByText('2026-04-15')).toBeVisible();
    await expect(page.getByText('2027-10-30')).toBeVisible();

    // Active project dropdown in top bar should show the new project
    const projectCombobox = page.getByRole('combobox', { name: /Active engineering project/i });
    await expect(projectCombobox).toBeVisible();
    await expect(projectCombobox).toContainText(testProjectName);

    // Edit Project updates consultant and dates cleanly
    await page.getByRole('button', { name: /Edit Project/i }).click();
    const editDialog = page.getByRole('dialog', { name: /Edit Engineering Project/i });
    await expect(editDialog).toBeVisible();
    const updatedConsultant = `Revised Consultants JV ${timestamp}`;
    await editDialog.getByLabel(/^Consultant$/i).fill(updatedConsultant);
    await editDialog.getByLabel(/Start Date/i).fill('2026-05-01');
    await editDialog.getByLabel(/Finish Date/i).fill('2028-01-15');
    await editDialog.getByRole('button', { name: /Save Changes/i }).click();
    await expect(editDialog).not.toBeVisible();

    await expect(page.getByText(updatedConsultant)).toBeVisible();
    await expect(page.getByText('2026-05-01')).toBeVisible();
    await expect(page.getByText('2028-01-15')).toBeVisible();
  });
});
