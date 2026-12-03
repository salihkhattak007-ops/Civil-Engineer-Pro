import { test, expect } from '@playwright/test';

test.describe('E2E: Startup and Full Module Navigation', () => {
  test('Application boots cleanly and renders Dashboard with core telemetry', async ({ page }) => {
    const consoleErrors: string[] = [];
    page.on('console', (msg) => {
      if (msg.type() === 'error') {
        consoleErrors.push(msg.text());
      }
    });

    await page.goto('/');
    await expect(page).toHaveTitle(/CIVIL ENGINEER PRO/i);

    // Verify header brand and initial breadcrumb
    const header = page.getByRole('banner');
    await expect(header.getByRole('button', { name: /CIVIL ENGINEER PRO/i })).toBeVisible();
    await expect(header.getByText('Dashboard', { exact: true })).toBeVisible();
    await expect(header.getByText('01', { exact: true })).toBeVisible();

    // Verify main workspace loaded
    await expect(page.getByRole('main')).toBeVisible();

    // Zero critical runtime exceptions
    const fatalErrors = consoleErrors.filter(
      (e) => !e.includes('favicon.ico') && !e.includes('React DevTools')
    );
    expect(fatalErrors).toHaveLength(0);
  });

  test('Navigates sequentially across all 25 modules without broken views or uncaught errors', async ({
    page,
  }) => {
    const uncaughtErrors: string[] = [];
    page.on('pageerror', (err) => {
      uncaughtErrors.push(err.message);
    });

    await page.goto('/');
    const header = page.getByRole('banner');

    const moduleSequence = [
      { name: 'Dashboard', code: '01' },
      { name: 'Projects', code: '02' },
      { name: 'Civil Engineering', code: '03' },
      { name: 'Quantity Surveying', code: '04' },
      { name: 'Surveying & GIS', code: '05' },
      { name: 'Topographic Survey', code: '06' },
      { name: 'Structural Engineering', code: '07' },
      { name: 'Architecture & Building Design', code: '08' },
      { name: 'CAD & BIM', code: '09' },
      { name: '3D Studio', code: '10' },
      { name: 'Roads & Highways', code: '11' },
      { name: 'Geotechnical Engineering', code: '12' },
      { name: 'Water & Environmental Engineering', code: '13' },
      { name: 'Construction Management', code: '14' },
      { name: 'QA/QC & HSE', code: '15' },
      { name: 'Documents & Reports', code: '16' },
      { name: 'Contracts & Procurement', code: '17' },
      { name: 'Business Management', code: '18' },
      { name: 'Google Business Profile', code: '19' },
      { name: 'Knowledge Hub', code: '20' },
      { name: 'AI Center', code: '21' },
      { name: 'AI Agents', code: '22' },
      { name: 'Automation Center', code: '23' },
      { name: 'Plugin Marketplace', code: '24' },
      { name: 'Settings', code: '25' },
    ];

    for (const mod of moduleSequence) {
      const button = page.getByRole('button', {
        name: new RegExp(`${mod.name}\\s+${mod.code}`, 'i'),
      });
      await expect(button).toBeVisible();
      await button.click();

      // Breadcrumb in header must update
      await expect(header.getByText(mod.name, { exact: true })).toBeVisible();
      await expect(header.getByText(mod.code, { exact: true })).toBeVisible();

      // Main content area must be non-empty
      const main = page.getByRole('main');
      await expect(main).toBeVisible();
    }

    expect(uncaughtErrors).toHaveLength(0);
  });

  test('Opens Ctrl+K / Ctrl+Shift+P command palette for module switching, workspace actions, project switching, and PDF export', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', { name: /Command Dashboard/i })).toBeVisible({
      timeout: 15000,
    });

    const header = page.getByRole('banner');
    const paletteDialog = page.getByRole('dialog', { name: /Global Command Palette/i });
    const paletteInput = paletteDialog.getByRole('combobox');

    // 1. Trigger Ctrl+K Command Palette and jump to Structural Engineering via search
    await page.keyboard.press('Control+k');
    await expect(paletteDialog).toBeVisible();
    await paletteInput.fill('Structural');
    await expect(paletteDialog.locator('mark').first()).toHaveText(/Structural/i);
    await paletteInput.press('Enter');
    await expect(paletteDialog).toBeHidden();
    await expect(header.getByText('Structural Engineering', { exact: true })).toBeVisible();
    await expect(header.getByText('07', { exact: true })).toBeVisible();

    // 2. Trigger Ctrl+Shift+P to open straight into '>' Actions mode and toggle unit system
    await page.keyboard.press('Control+Shift+P');
    await expect(paletteDialog).toBeVisible();
    await expect(paletteInput).toHaveValue('>');
    await expect(paletteDialog.getByRole('tab', { name: /Actions/i })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await paletteInput.fill('>units');
    await paletteInput.press('Enter');
    await expect(page.getByTestId('command-palette-toast')).toContainText(/Imperial/i);
    await expect(header.getByRole('button', { name: /Switch units \(current: Imperial\)/i })).toBeVisible();

    // Restore units back to SI via Ctrl+K
    await page.keyboard.press('Control+k');
    await paletteInput.fill('>units');
    await paletteInput.press('Enter');
    await expect(header.getByRole('button', { name: /Switch units \(current: SI\)/i })).toBeVisible();

    // 3. Switch active project via '#' prefix and verify Recent history surfaces on next open
    await page.keyboard.press('Control+k');
    await paletteInput.fill('#BLD');
    await expect(paletteDialog.getByRole('tab', { name: /Projects/i })).toHaveAttribute(
      'aria-selected',
      'true'
    );
    await paletteInput.press('Enter');
    await expect(page.getByTestId('command-palette-toast')).toContainText(/BLD-2026-008/i);

    await page.keyboard.press('Control+k');
    await expect(paletteDialog.getByText('Recent', { exact: true })).toBeVisible();
    await paletteInput.fill('Dashboard');
    await paletteInput.press('Enter');
    await expect(header.getByText('Dashboard', { exact: true })).toBeVisible();

    // 4. Export Dashboard PDF report directly from Command Palette ('>pdf')
    await page.keyboard.press('Control+k');
    await paletteInput.fill('>pdf');
    const [download] = await Promise.all([
      page.waitForEvent('download'),
      paletteInput.press('Enter'),
    ]);
    expect(download.suggestedFilename()).toMatch(/^CEP-DASH-.*\.pdf$/);
    await expect(page.getByTestId('command-palette-toast')).toContainText(/Exported CEP-DASH-/i);
  });

  test('Renders interactive D3 project completion and budget status summary card on DashboardWorkspace', async ({
    page,
  }) => {
    await page.goto('/');
    const d3Card = page.getByTestId('d3-portfolio-summary-card');
    await expect(d3Card).toBeVisible({ timeout: 15000 });

    // D3 completion bars and budget donut arcs must render
    const completionBars = page.locator('[data-testid="d3-completion-svg"] rect.d3-completion-bar');
    const donutArcs = page.locator('[data-testid="d3-budget-donut-svg"] path.d3-budget-arc');
    await expect(completionBars).toHaveCount(4);
    expect(await donutArcs.count()).toBeGreaterThanOrEqual(2);

    // Filtering by Active updates rendered D3 bar count cleanly
    await d3Card.getByRole('button', { name: 'Active', exact: true }).click();
    await expect(completionBars).toHaveCount(2);

    // Reset filter to All and switch sort order
    await d3Card.getByRole('button', { name: 'All', exact: true }).click();
    await expect(completionBars).toHaveCount(4);
    await d3Card.getByLabel('Sort D3 projects by').selectOption('burn');
    await expect(page.getByTestId('d3-project-inspector')).toBeVisible();
  });

  test('Converts length, pressure, and structural loads accurately in Dashboard Engineering Unit Converter', async ({
    page,
  }) => {
    await page.goto('/');
    const converter = page.getByTestId('engineering-unit-converter');
    await expect(converter).toBeVisible({ timeout: 15000 });

    const input = converter.getByTestId('converter-input-value');
    const result = converter.getByTestId('converter-result-value');

    // 1. Exact meters -> feet conversion (3.048 m = 10 ft)
    await input.fill('3.048');
    await expect(result).toHaveText('10');

    // Swap feet -> meters
    await converter.getByTestId('converter-swap-btn').click();
    await input.fill('100');
    await expect(result).toHaveText('30.48');

    // 2. Pressure preset (f'c 28 MPa -> psi ≈ 4,061.06 psi)
    await converter.getByRole('button', { name: "f'c 28 MPa → psi" }).click();
    await expect(result).toHaveText('4,061.06');

    // 3. Force / Load tab (500 kN -> kip ≈ 112.404 kip)
    await converter.getByRole('tab', { name: 'Force / Load' }).click();
    await expect(result).toHaveText('112.404');

    // 4. Invalid input shows alert and clears numeric output instead of faking a fallback
    await input.fill('invalid');
    await expect(converter.getByRole('alert')).toBeVisible();
    await expect(result).toHaveText('—');
  });

  test('Renders Project Schedule & Key Milestones Gantt chart with interactive scope, filter, and collapse controls', async ({
    page,
  }) => {
    await page.goto('/');
    const gantt = page.getByTestId('project-gantt-chart');
    await expect(gantt).toBeVisible({ timeout: 15000 });

    // Portfolio view shows all 4 non-archived project bars and linked milestone bars + diamonds
    await expect(gantt.getByTestId('gantt-project-bar')).toHaveCount(4);
    expect(await gantt.getByTestId('gantt-milestone-bar').count()).toBeGreaterThanOrEqual(4);
    expect(await gantt.getByTestId('gantt-milestone-diamond').count()).toBeGreaterThanOrEqual(4);

    // Switch to Active Project zoomed milestone timeline
    await gantt.getByRole('button', { name: 'Active Project', exact: true }).click();
    await expect(gantt.getByTestId('gantt-project-bar')).toHaveCount(1);

    // Clicking a milestone updates the Schedule Inspector footer
    await gantt.getByTestId('gantt-milestone-bar').first().click();
    await expect(gantt.getByTestId('gantt-schedule-inspector')).toBeVisible();

    // Switch back to All Projects and test Critical filter
    await gantt.getByRole('button', { name: 'All Projects', exact: true }).click();
    await gantt.getByRole('button', { name: 'Critical', exact: true }).click();
    expect(await gantt.getByTestId('gantt-milestone-bar').count()).toBeGreaterThanOrEqual(1);
    await gantt.getByRole('button', { name: 'All', exact: true }).click();
    await expect(gantt.getByTestId('gantt-project-bar')).toHaveCount(4);

    // Download CSV exports project and milestone schedule rows for external scheduling tools
    const downloadPromise = page.waitForEvent('download');
    await gantt.getByTestId('gantt-download-csv-btn').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^CEP-GANTT-SCHEDULE-ALL-\d{4}-\d{2}-\d{2}\.csv$/);
    await expect(gantt.getByTestId('gantt-csv-export-status')).toContainText('Exported');
  });

  test('Pro Engineering Controls supports EVM what-if forecasting, CSV export, Concrete & Rebar log persistence, and Risk Register drill-down', async ({
    page,
  }) => {
    await page.goto('/');
    const pro = page.getByTestId('pro-engineering-workbench');
    await expect(pro).toBeVisible({ timeout: 15000 });

    // 1. EVM Forecast tab reacts live to Escalation slider & Pending VOs toggle
    const eacLocator = pro.getByTestId('evm-simulated-eac');
    const initialEac = (await eacLocator.textContent())?.trim() ?? '';
    expect(initialEac.length).toBeGreaterThan(0);

    await pro.getByTestId('evm-include-vos-checkbox').uncheck();
    await pro.getByTestId('evm-escalation-slider').fill('25');
    const updatedEac = (await eacLocator.textContent())?.trim() ?? '';
    expect(updatedEac).not.toEqual(initialEac);

    // 2. Portfolio EVM CSV export fires a valid .csv download
    const downloadPromise = page.waitForEvent('download');
    await pro.getByTestId('export-portfolio-csv-btn').click();
    const download = await downloadPromise;
    expect(download.suggestedFilename()).toMatch(/^CEP-PORTFOLIO-EVM-\d{4}-\d{2}-\d{2}\.csv$/);

    // 3. Concrete & Rebar Field Estimator computes exact wet volume and saves to IndexedDB project log
    await pro.getByRole('tab', { name: /Concrete & Rebar/i }).click();
    await expect(pro.getByTestId('pro-concrete-panel')).toBeVisible();
    await pro.getByTestId('takeoff-length').fill('6');
    await pro.getByTestId('takeoff-width').fill('4');
    await pro.getByTestId('takeoff-depth').fill('0.5');
    await pro.getByTestId('takeoff-count').fill('1');
    await pro.getByTestId('takeoff-wastage-pct').fill('0');
    await expect(pro.getByTestId('takeoff-wet-volume')).toHaveText('12 m³');

    await pro.getByTestId('save-takeoff-btn').click();
    await expect(pro.getByTestId('takeoff-save-status')).toContainText('Saved to');

    // 3b. Bar Bending Schedule (BBS) adds a bar mark, exports CSV, and saves to IndexedDB log
    await pro.getByRole('tab', { name: /Bar Bending \(BBS\)/i }).click();
    await expect(pro.getByTestId('pro-bbs-panel')).toBeVisible();
    await pro.getByTestId('bbs-add-bar-btn').click();
    await expect(pro.getByTestId('bbs-row-BM-04')).toBeVisible();
    await pro.getByTestId('bbs-save-log-btn').click();
    await expect(pro.getByTestId('bbs-status-notice')).toContainText('Saved BBS');

    // 3c. Interactive Structural Beam SFD/BMD solver switches boundary conditions, exports CSV, and saves to log
    await pro.getByRole('tab', { name: /Beam SFD\/BMD/i }).click();
    await expect(pro.getByTestId('pro-beam-panel')).toBeVisible();
    await expect(pro.getByTestId('beam-sfd-bmd-svg')).toBeVisible();
    const ssMoment = (await pro.getByTestId('beam-max-moment').textContent())?.trim() ?? '';
    await pro.getByTestId('beam-support-cantilever').click();
    const cantMoment = (await pro.getByTestId('beam-max-moment').textContent())?.trim() ?? '';
    expect(cantMoment).not.toEqual(ssMoment);

    const beamCsvPromise = page.waitForEvent('download');
    await pro.getByTestId('beam-export-csv-btn').click();
    const beamCsv = await beamCsvPromise;
    expect(beamCsv.suggestedFilename()).toMatch(/^CEP-BEAM-SFD-BMD-.*\.csv$/);

    await pro.getByTestId('beam-save-log-btn').click();
    await expect(pro.getByTestId('beam-status-notice')).toContainText('Saved Beam SFD/BMD');

    // 4. Cross-Module Risk Register displays live findings and navigates to target module
    await pro.getByRole('tab', { name: /Risk Register/i }).click();
    await expect(pro.getByTestId('pro-risks-panel')).toBeVisible();
    const firstRiskRow = pro.locator('[data-testid^="risk-row-"]').first();
    await expect(firstRiskRow).toBeVisible();
    await firstRiskRow.getByRole('button').click();
    await expect(pro).toBeHidden();
  });

  test('Projects module 2D Site Map overlay renders responsive canvas, pins sites with Geolocation API, and shows quick summary on pin tap', async ({
    page,
    context,
  }) => {
    await context.grantPermissions(['geolocation']);
    await context.setGeolocation({ latitude: 34.0259, longitude: 71.5601 });

    await page.goto('/');
    await page.getByRole('button', { name: /Projects\s*02/i }).click();
    await expect(page.getByTestId('open-site-map-btn')).toBeVisible({ timeout: 15000 });

    // Open 2D Site Map overlay
    await page.getByTestId('open-site-map-btn').click();
    const overlay = page.getByTestId('project-site-map-overlay');
    await expect(overlay).toBeVisible();
    await expect(overlay.getByTestId('site-map-canvas')).toBeVisible();

    // Tap a project site pin on the canvas and verify quick summary updates
    await overlay.getByTestId('site-map-pin-BLD-2026-008').click();
    await expect(overlay.getByTestId('site-map-summary-code')).toHaveText('BLD-2026-008');
    await expect(overlay.getByTestId('site-map-summary-name')).toContainText('Regional Medical Complex');

    // Use browser Geolocation API to locate user and compute distance
    await overlay.getByTestId('site-map-locate-btn').click();
    await expect(overlay.getByTestId('site-map-geo-status')).toContainText('GPS fix acquired');
    await expect(overlay.getByTestId('site-map-distance-from-user')).toBeVisible();

    // Pin selected project site to GPS coordinates and persist to IndexedDB
    await overlay.getByTestId('site-map-pin-gps-btn').click();
    await expect(overlay.getByTestId('site-map-geo-status')).toContainText('Pinned BLD-2026-008 to GPS');
    await expect(overlay.getByTestId('site-map-coord-source')).toHaveText('GPS Pinned');

    // Measure geodesic distance & true-north azimuth bearing between two project sites
    await overlay.getByTestId('site-map-measure-btn').click();
    await overlay.getByTestId('site-map-pin-KPR-2026-014').click();
    await overlay.getByTestId('site-map-pin-STR-2025-021').click();
    await expect(overlay.getByTestId('site-map-measure-readout')).toContainText('Survey Baseline');
    await expect(overlay.getByTestId('site-map-measure-readout')).toContainText('Azimuth');

    // Export GeoJSON file for external GIS / CAD tools
    const geoJsonDownload = page.waitForEvent('download');
    await overlay.getByTestId('site-map-export-geojson-btn').click();
    const dl = await geoJsonDownload;
    expect(dl.suggestedFilename()).toMatch(/^CEP-SITE-MAP-\d{4}-\d{2}-\d{2}\.geojson$/);

    // Close overlay via close button
    await overlay.getByTestId('close-site-map-btn').click();
    await expect(overlay).toBeHidden();
  });
});



