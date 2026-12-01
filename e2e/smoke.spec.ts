import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

/**
 * End-to-end smoke test of the built app (server + web client) in Microsoft Edge.
 * Run with `npm run test:e2e` (builds the web client first).
 */
test('3D campus renders live demo data and inspection works', async ({ page, request }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(m.text());
  });

  await page.addInitScript(() => localStorage.setItem('asm.view', 'city'));
  // The studio campus (ADR-027) is procedural; it needs no model files to render.
  await page.goto('/');
  await expect(page.getByText('Server connected')).toBeVisible();

  // First run on this computer: the guided tour opens by itself and can be skipped.
  const tour = page.getByRole('dialog', { name: 'Tutorial' });
  await expect(tour).toContainText('Welcome to AI Studio Manager');
  await tour.getByRole('button', { name: 'Skip tour' }).click();
  await expect(tour).toHaveCount(0);

  // Empty campus: only the reception (unassigned district).
  await expect(page.locator('.world canvas')).toBeVisible();
  await expect(page.locator('.city-label')).toHaveCount(1);

  // Large demo: three demo studios with 13 department rooms each, and HQ room signs.
  const start = await request.post('/api/demo/start', { data: { scale: 'large' }, headers: { origin: 'http://127.0.0.1:47901' } });
  expect(start.status()).toBe(204);
  await expect(page.locator('.city-label')).toHaveCount(4);
  await expect(page.locator('.building-label')).toHaveCount(39);
  await expect(page.locator('.city-label.demo')).toHaveCount(3);
  await expect(page.locator('.room-sign')).toHaveCount(12);

  // The renderer is running and produces frames.
  await page.getByLabel('Performance').check();
  await expect(page.locator('.world-perf')).toContainText('fps', { timeout: 10_000 });
  const perf = await page.evaluate(() => (globalThis as unknown as { __asmPerf?: { fps: number; calls: number } }).__asmPerf);
  expect(perf?.fps ?? 0).toBeGreaterThan(5);
  expect(perf?.calls ?? 0).toBeGreaterThan(10);
  expect(perf?.calls ?? 999).toBeLessThan(150); // draw-call budget, docs/architecture.md §8

  // Selecting a city in the list focuses it; selecting an agent row opens the shared detail drawer.
  await page.locator('.city-row', { hasText: 'Sky Docks (Demo)' }).click();
  await expect(page.locator('.city-row.selected')).toContainText('Sky Docks');
  await page.locator('.agents tbody tr').first().click();
  await expect(page.getByLabel('Agent details')).toBeVisible();

  // The 2D Ops view still works and the department tile opens the department drawer.
  await page.getByRole('button', { name: 'Ops 2D' }).click();
  await page.locator('.dept .dept-name', { hasText: 'Quality Assurance' }).click();
  await expect(page.getByLabel('Department details')).toBeVisible();

  // V0.4: every demo studio has an inventory; the Asset Warehouse drawer lists its files.
  await expect(page.locator('.city-inventory', { hasText: 'files' })).toHaveCount(3);
  await page.locator('.dept .dept-name', { hasText: 'Asset Warehouse' }).click();
  await expect(page.getByLabel('Department details')).toContainText('Asset inventory (all departments)');
  await expect(page.locator('.assets li').first()).toBeVisible();

  // V0.4: the task board takes a Director note and marks it done.
  await page.getByRole('button', { name: 'Board', exact: true }).click();
  await page.getByLabel('New note').fill('E2E note');
  await page.getByRole('button', { name: 'Add note' }).click();
  const card = page.locator('.card.note', { hasText: 'E2E note' });
  await expect(card).toBeVisible();
  await card.getByRole('button', { name: '✓ Done' }).click();
  await expect(page.locator('.card.note.done', { hasText: 'E2E note' })).toBeVisible();

  // ADR-038: a registered project gets one room per main folder; the room editor renames, moves and saves them.
  const folder = mkdtempSync(join(tmpdir(), 'asm-e2e-proj-'));
  for (const name of ['Invoices', 'Contracts', 'Plans']) {
    mkdirSync(join(folder, name));
    writeFileSync(join(folder, name, 'file.txt'), 'x');
  }
  const reg = await request.post('/api/projects', { data: { rootPath: folder, name: 'E2E Game' }, headers: { origin: 'http://127.0.0.1:47901' } });
  expect(reg.status()).toBe(201);
  await page.locator('.city-item', { hasText: 'E2E Game' }).getByRole('button', { name: 'Rooms' }).click();
  const editor = page.getByRole('complementary', { name: 'Rooms' });
  await expect(editor).toContainText('3 of at most 12 rooms');
  await expect(editor.getByLabel('Folder of Contracts')).toHaveValue('Contracts');
  await editor.getByLabel('Move Invoices to the other arm').click();
  await editor.getByLabel('Name of room 1 on the east arm').fill('Drawings');
  await editor.getByRole('button', { name: '+ Add room' }).first().click();
  await expect(editor).toContainText('4 of at most 12 rooms');
  await editor.getByLabel('Remove New room').click();
  await editor.getByRole('button', { name: 'Save rooms' }).click();
  await expect(editor).toContainText('Saved.');
  await expect(editor.getByRole('button', { name: 'Save rooms' })).toBeDisabled();
  await editor.getByLabel('Folder of Drawings').fill('Missing');
  await editor.getByRole('button', { name: 'Save rooms' }).click();
  await expect(editor).toContainText('does not exist');
  errors.splice(errors.findIndex((e) => e.includes('400')), 1); // the browser logs the refused save
  await editor.getByLabel('Close rooms').click();
  await page.getByRole('button', { name: 'City 3D' }).click();

  // V0.5: the command center starts a confirmed order (fake Claude Code CLI) and shows its progress.
  await page.getByRole('button', { name: 'Command', exact: true }).click();
  await page.getByLabel('Order project').selectOption({ label: 'E2E Game' });
  await page.getByLabel('Order', { exact: true }).fill('Plan the player refactor');
  await page.getByRole('button', { name: 'Review and start…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Confirm session start' });
  await expect(dialog).toContainText(folder);
  await expect(dialog).toContainText('Plan only');
  await dialog.getByRole('button', { name: 'Start session' }).click();
  await expect(page.locator('.deleg-view .deleg-status')).toHaveText('completed', { timeout: 15_000 });
  await expect(page.locator('.deleg-result')).toContainText('Plan: refactor Player.');
  await expect(page.locator('.deleg-stream .ev-tool')).toContainText('Read');
  await page.locator('details.audit summary').click();
  await expect(page.locator('details.audit')).toContainText('delegation.start');
  await page.getByRole('button', { name: 'City 3D' }).click();

  // Demo data (with its inventory, rules and notes) is removed completely.
  await request.delete('/api/demo', { headers: { origin: 'http://127.0.0.1:47901' } });
  await page.getByRole('button', { name: 'City 3D' }).click();
  await expect(page.locator('.city-label')).toHaveCount(2); // the reception and the registered E2E project

  // V1.0 settings: version, monitor status with a confirmation dialog (cancelled), and purge behind a typed phrase.
  await page.getByRole('button', { name: /Settings/ }).click();
  const settings = page.getByRole('complementary', { name: 'Settings' });
  await expect(settings).toContainText('1.1.0');
  // V1.1: sounds can be switched off, the courtyard and room choices are listed per project.
  const sounds = settings.getByLabel('Play sounds');
  await expect(sounds).toBeChecked();
  await sounds.uncheck();
  await expect(settings.getByLabel('Sound volume')).toBeDisabled();
  await sounds.check();
  await expect(settings.getByLabel('E2E Game: Automatic')).toBeChecked();
  await expect(settings.getByRole('button', { name: 'Edit rooms…' })).toBeVisible();
  await expect(settings).toContainText('Updates are handled by the installed desktop app');
  await expect(settings).toContainText('Not installed'); // the sandbox Claude config has no plugin
  await settings.getByRole('button', { name: 'Install…' }).click();
  const confirmInstall = page.getByRole('dialog', { name: 'Confirm monitor install' });
  await expect(confirmInstall).toContainText('Back up');
  await confirmInstall.getByRole('button', { name: 'Cancel' }).click();
  await expect(confirmInstall).toHaveCount(0);
  const purge = settings.getByRole('button', { name: 'Delete all data' });
  await expect(purge).toBeDisabled();
  await settings.getByLabel('Purge confirmation').fill('DELETE ALL');
  await purge.click();
  await expect(settings).toContainText('All app data was deleted');
  await expect(page.locator('.city-label')).toHaveCount(1); // only the reception is left
  expect(existsSync(folder)).toBe(true); // the project folder itself is untouched

  // The tour opens again from the top bar, walks through every step and stays closed after a reload.
  await page.getByRole('button', { name: '? Tutorial' }).click();
  await expect(tour).toContainText('1 / 11');
  for (let i = 1; i < 11; i += 1) await tour.getByRole('button', { name: 'Next' }).click();
  await expect(tour).toContainText('11 / 11');
  await expect(tour).toContainText('MIT License');
  await tour.getByRole('button', { name: 'Finish' }).click();
  await expect(tour).toHaveCount(0);
  await page.reload();
  await expect(page.getByText('Server connected')).toBeVisible();
  await expect(page.locator('.world canvas')).toBeVisible();
  await expect(tour).toHaveCount(0);

  expect(errors).toEqual([]);
});
