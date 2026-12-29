/**
 * UI refresh — before/after screenshots of the pages a refresh pass touches.
 *
 *   UI_SHOTS=before|after E2E_USER=admin E2E_PASS=... \
 *     npx playwright test e2e/ui-refresh.spec.ts
 *
 * Writes ui-shots/<UI_SHOTS>/<page>-<desktop|mobile|desktop-pt>.png
 * against a LOCAL stack (backend :5000 + vite :3000 by default, E2E_BASE_URL
 * to override). Each test also asserts that no font is fetched from Google:
 * the app must render on a slow or offline network (design doc, goals).
 */

import { test, expect, Page } from '@playwright/test';
import fs from 'fs';
import path from 'path';

const BASE_URL = process.env.E2E_BASE_URL || 'http://localhost:3000';
const SHOTS = process.env.UI_SHOTS || 'after';
const OUT_DIR = path.resolve(__dirname, '../ui-shots', SHOTS);
const USER = process.env.E2E_USER || 'admin';
const PASS = process.env.E2E_PASS || '';

const PAGES: Array<{ name: string; path: string; auth: boolean }> = [
  { name: 'login', path: '/login', auth: false },
  { name: 'dashboard', path: '/app', auth: true },
  { name: 'patients', path: '/app/patients', auth: true },
  { name: 'patient-form', path: '/app/patients/nouveau', auth: true },
  { name: 'patient-detail', path: '/app/patients/1', auth: true },
  { name: 'file-attente', path: '/app/file-attente', auth: true },
  { name: 'parcours', path: '/app/parcours', auth: true },
];

const VARIANTS = [
  { suffix: 'desktop', viewport: { width: 1440, height: 900 }, locale: null as string | null },
  { suffix: 'mobile', viewport: { width: 375, height: 812 }, locale: null },
  { suffix: 'desktop-pt', viewport: { width: 1440, height: 900 }, locale: 'pt' },
];

// Cached on disk, not just in memory: Playwright restarts the worker after
// every failed test, and re-logging in each time trips the auth rate limiter
// ("Trop de tentatives de connexion") after a handful of pages.
const SESSION_FILE = path.resolve(__dirname, '../ui-shots/.session.json');
let session: { token: string; user: unknown } | null = null;
async function getSession() {
  if (session) return session;
  if (fs.existsSync(SESSION_FILE)) {
    session = JSON.parse(fs.readFileSync(SESSION_FILE, 'utf8'));
    const me = await fetch(`${BASE_URL}/api/auth/me`, { headers: { Authorization: `Bearer ${session!.token}` } });
    if (me.ok) return session!;
    session = null;
  }
  const res = await fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: USER, password: PASS }),
  });
  const data = await res.json();
  if (!data.token) throw new Error(`Login failed: ${JSON.stringify(data)}`);
  session = { token: data.token, user: data.user };
  fs.mkdirSync(path.dirname(SESSION_FILE), { recursive: true });
  fs.writeFileSync(SESSION_FILE, JSON.stringify(session));
  return session;
}

function watchGoogleFonts(page: Page): string[] {
  const hits: string[] = [];
  page.on('request', (r) => {
    if (/fonts\.(googleapis|gstatic)\.com/.test(r.url())) hits.push(r.url());
  });
  return hits;
}

async function prepare(page: Page, auth: boolean, locale: string | null) {
  await page.goto(BASE_URL + '/login');
  const s = auth ? await getSession() : null;
  await page.evaluate(({ s, locale }) => {
    if (s) {
      localStorage.setItem('token', s.token);
      localStorage.setItem('user', JSON.stringify({ ...(s.user as object), must_change_password: false }));
    }
    // Same key LocaleSelector / i18n.setLocale persist.
    if (locale) localStorage.setItem('locale', locale);
    else localStorage.removeItem('locale');
  }, { s, locale });
}

for (const v of VARIANTS) {
  test.describe(`ui-refresh ${v.suffix}`, () => {
    test.use({ viewport: v.viewport });
    for (const p of PAGES) {
      test(`${p.name} (${v.suffix})`, async ({ page }) => {
        const googleHits = watchGoogleFonts(page);
        // A rate-limited API (429) renders near-empty pages that pass every
        // layout check vacuously: treat it as a harness failure.
        const throttled: string[] = [];
        page.on('response', (r) => { if (r.status() === 429) throttled.push(r.url()); });
        await prepare(page, p.auth, v.locale);
        await page.goto(BASE_URL + p.path);
        await page.waitForLoadState('networkidle');
        await page.waitForTimeout(500);
        await page.screenshot({ path: path.join(OUT_DIR, `${p.name}-${v.suffix}.png`), fullPage: true });
        expect(throttled, 'API rate-limited during capture: restart the local backend').toEqual([]);
        expect(googleHits, 'fonts must be served by the app, not Google').toEqual([]);
        if (v.viewport.width < 768) {
          // Phones: the page itself must not scroll sideways (tables may, inside themselves).
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
          expect(overflow, 'horizontal page overflow (px) at phone width').toBeLessThanOrEqual(0);
        }
      });
    }
  });
}
