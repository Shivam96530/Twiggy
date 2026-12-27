import { chromium, expect } from '@playwright/test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
const origin = process.env.BROWSER_BASE_URL ?? 'http://127.0.0.1:3000';
const browser = await chromium.launch({ headless: true, args: ['--no-sandbox'] });
const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
const errors = [], checks = [];
page.on('pageerror', e => errors.push(e.message));
async function check(name, action) { await action(); checks.push({ check: name, passed: true }); console.log(`PASS ${name}`); }
try {
  await page.goto(origin, { waitUntil: 'networkidle' });
  const guestBtn = page.getByRole('button', { name: 'Keep exploring as a guest' });
  if (await guestBtn.isVisible()) await guestBtn.click();
  await expect(page.getByRole('heading', { name: 'Good food. Great choices.' })).toBeVisible();
  await check('desktop layout has no horizontal overflow', async () => { assert.equal(await page.evaluate(() => document.body.scrollWidth), 1440); await expect(page.locator('.inspiration .food-card')).toHaveCount(3); });
  await check('preferences save and persist', async () => { await page.getByRole('button', { name: 'Food preferences', exact: true }).click(); await expect(page.getByRole('heading', { name: 'Food that fits you.' })).toBeVisible(); await page.locator('#profile-budget').fill('650'); await page.getByRole('button', { name: 'Save preferences', exact: true }).click(); await expect(page.getByRole('button', { name: 'Preferences saved', exact: true })).toBeVisible(); });
  await page.getByRole('button', { name: 'Ask Genie', exact: true }).click();
  await page.getByRole('textbox', { name: 'Message Genie' }).fill('Something spicy under ₹300 in 30 minutes.');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.locator('.confirmation-box')).toBeVisible({ timeout: 30000 });
  await check('Genie streams a safe preview with readable tool calls', async () => { await expect(page.locator('.order-card')).toHaveCount(0); const text = await page.locator('.cart-card').innerText(); assert.ok(text.includes('To pay')); await page.locator('.tool-trace').first().locator('summary').first().click(); await expect(page.locator('.trace-list').first()).toBeVisible(); });
  await check('Confirm button places exactly one order after the preview', async () => { await page.getByRole('button', { name: 'Confirm order', exact: true }).click(); await expect(page.locator('.order-card').first()).toBeVisible({ timeout: 30000 }); const response = await page.request.get(`${origin}/api/workspace`); const workspace = await response.json(); assert.equal(workspace.orders.length, 1); });
  await page.screenshot({ path: 'artifacts/genie-tracking.png', fullPage: true });
  await check('order tracking and discovery pages work', async () => { await page.getByRole('button', { name: 'My orders', exact: true }).click(); await expect(page.locator('.order-history .order-card')).toHaveCount(1); await page.getByRole('button', { name: 'Discover food', exact: true }).click(); await expect(page.locator('.dish-discovery-grid .food-card').first()).toBeVisible({ timeout: 20000 }); });
  await check('signup creates a separate private account', async () => { await page.getByRole('button', { name: 'Sign in to your account' }).click(); await page.locator('#auth-name').fill('Browser Test Diner'); await page.locator('#auth-email').fill(`browser-${Date.now()}@example.com`); await page.locator('#auth-password').fill('SafeTesting123!'); await page.locator('#auth-city').selectOption('Delhi'); await page.getByRole('button', { name: 'Create my account' }).click(); await expect(page.locator('.profile-info strong')).toHaveText('Browser Test Diner', { timeout: 20000 }); const response = await page.request.get(`${origin}/api/workspace`); const workspace = await response.json(); assert.equal(workspace.orders.length, 0); assert.equal(workspace.user.profile.city, 'Delhi'); });
  await page.screenshot({ path: 'artifacts/genie-preferences.png', fullPage: true });
  const mobile = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true });
  await mobile.goto(origin, { waitUntil: 'networkidle' });
  const mobileGuestBtn = mobile.getByRole('button', { name: 'Keep exploring as a guest' });
  if (await mobileGuestBtn.isVisible()) await mobileGuestBtn.click();
  await check('mobile layout and navigation work without overflow', async () => { assert.equal(await mobile.evaluate(() => document.body.scrollWidth), 390); await mobile.getByRole('button', { name: 'Open navigation' }).click(); await mobile.getByRole('button', { name: 'Discover food', exact: true }).click(); await expect(mobile.locator('.dish-discovery-grid .food-card').first()).toBeVisible({ timeout: 20000 }); });
  await mobile.screenshot({ path: 'artifacts/genie-mobile-discovery.png', fullPage: true });
  assert.deepEqual(errors, []);
  writeFileSync('artifacts/browser-results.json', JSON.stringify({ at: new Date().toISOString(), origin, checks, browserErrors: errors }, null, 2));
  console.log(`${checks.length} browser checks passed with no runtime errors.`);
} catch (error) { await page.screenshot({ path: 'artifacts/browser-failure.png', fullPage: true }); writeFileSync('artifacts/browser-results.json', JSON.stringify({ at: new Date().toISOString(), origin, checks, error: String(error), browserErrors: errors }, null, 2)); throw error; }
finally { await browser.close(); }
