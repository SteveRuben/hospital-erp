/**
 * UI refresh — before/after screenshots of the pages a refresh pass touches.
 *
 *   UI_SHOTS=before|after UI_PASS=reception|consultation|lab E2E_USER=admin E2E_PASS=... \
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

type ShotPage = { name: string; path: string; auth: boolean; action?: (page: Page) => Promise<void> };

// One page set per refresh pass (design doc, "one workflow per pass").
// UI_PASS picks the set; the default keeps the reception run unchanged.
const PASSES: Record<string, ShotPage[]> = {
  reception: [
    { name: 'login', path: '/login', auth: false },
    { name: 'dashboard', path: '/app', auth: true },
    { name: 'patients', path: '/app/patients', auth: true },
    { name: 'patient-form', path: '/app/patients/nouveau', auth: true },
    { name: 'patient-detail', path: '/app/patients/:longName', auth: true },
    { name: 'file-attente', path: '/app/file-attente', auth: true },
    { name: 'parcours', path: '/app/parcours', auth: true },
  ],
  consultation: [
    { name: 'consultations', path: '/app/consultations', auth: true },
    { name: 'consultation-form', path: '/app/consultations/nouvelle', auth: true },
    { name: 'rendezvous', path: '/app/rendezvous', auth: true },
    {
      name: 'rendezvous-planning', path: '/app/rendezvous', auth: true,
      action: async (page) => { await page.locator('.tabs .tab-item').nth(1).click(); await page.waitForLoadState('networkidle'); },
    },
    {
      name: 'rendezvous-form', path: '/app/rendezvous/nouveau', auth: true,
      // Doctor + day chosen, so the free-slot picker and priority choice show.
      action: async (page) => {
        await page.locator('select.form-select').first().selectOption({ index: 1 });
        await page.locator('input[type="datetime-local"]').fill(`${new Date().toISOString().slice(0, 10)}T09:00`);
        await page.waitForLoadState('networkidle');
      },
    },
  ],
  lab: [
    { name: 'laboratoire', path: '/app/laboratoire', auth: true },
    {
      name: 'laboratoire-table', path: '/app/laboratoire', auth: true,
      action: async (page) => { await page.locator('.page-header button').nth(1).click(); await page.waitForLoadState('networkidle'); },
    },
    {
      name: 'laboratoire-result', path: '/app/laboratoire', auth: true,
      // Opens the result-entry dialog on the card waiting in 'analyse'.
      action: async (page) => { await page.locator('.kanban-column').nth(3).locator('.kanban-card button').first().click(); await page.waitForTimeout(300); },
    },
    { name: 'examen-form', path: '/app/laboratoire/nouveau', auth: true },
    { name: 'examen-form-edit', path: '/app/laboratoire/:labExam/modifier', auth: true },
  ],
};
const PASS_NAME = process.env.UI_PASS || 'reception';
const PAGES = PASSES[PASS_NAME];
if (!PAGES) throw new Error(`Unknown UI_PASS "${PASS_NAME}" (known: ${Object.keys(PASSES).join(', ')})`);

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

// Review focus #4: a long hyphenated name must wrap. The spec seeds this
// patient itself (found by name, created if missing), so it runs on any DB.
const LONG_NOM = 'Mbarga-Essomba';
const LONG_PRENOM = 'Jean-Baptiste Emmanuel';
let longPatientId: number | null = null;
async function longNamePatientId(token: string): Promise<number> {
  if (longPatientId) return longPatientId;
  const H = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const found = await (await fetch(`${BASE_URL}/api/patients?search=${encodeURIComponent(LONG_NOM)}`, { headers: H })).json();
  const rows = Array.isArray(found) ? found : found.data ?? [];
  const hit = rows.find((r: any) => r.nom === LONG_NOM);
  if (hit) return (longPatientId = hit.id);
  const created = await (await fetch(`${BASE_URL}/api/patients`, {
    method: 'POST', headers: H,
    body: JSON.stringify({ nom: LONG_NOM, prenom: LONG_PRENOM, sexe: 'M', date_naissance: '1978-11-02',
      telephone: '+237690000000', ville: 'Douala', contact_urgence_nom: 'Marie-Claire Mbarga', contact_urgence_telephone: '+237670000000' }),
  })).json();
  if (!created.id) throw new Error(`Seeding the long-name patient failed: ${JSON.stringify(created)}`);
  return (longPatientId = created.id);
}

// Consultation pass: one consultation (long diagnostic, must truncate) and
// one urgent appointment today for the long-name patient, created only if
// missing, so the list pages are not empty on a fresh database.
let consultationSeeded = false;
async function seedConsultationData(token: string): Promise<void> {
  if (consultationSeeded) return;
  const H = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const pid = await longNamePatientId(token);
  const medecins = await (await fetch(`${BASE_URL}/api/medecins`, { headers: H })).json();
  const medecinId = (Array.isArray(medecins) ? medecins : medecins.data ?? [])[0]?.id;
  if (!medecinId) throw new Error('Seeding needs at least one doctor in the local database');
  const rows = (x: any) => (Array.isArray(x) ? x : x.data ?? []);
  const consultations = rows(await (await fetch(`${BASE_URL}/api/consultations`, { headers: H })).json());
  if (!consultations.some((c: any) => c.patient_id === pid)) {
    const r = await fetch(`${BASE_URL}/api/consultations`, { method: 'POST', headers: H, body: JSON.stringify({
      patient_id: pid, medecin_id: medecinId, motif: 'Fièvre et céphalées depuis trois jours',
      diagnostic: 'Paludisme simple à Plasmodium falciparum, sans signe de gravité, TDR positif' }) });
    if (!r.ok) throw new Error(`Seeding a consultation failed: ${r.status} ${await r.text()}`);
  }
  const today = new Date().toISOString().slice(0, 10);
  const rdvs = rows(await (await fetch(`${BASE_URL}/api/rendezvous`, { headers: H })).json());
  if (!rdvs.some((r: any) => r.patient_id === pid && String(r.date_rdv).startsWith(today))) {
    const r = await fetch(`${BASE_URL}/api/rendezvous`, { method: 'POST', headers: H, body: JSON.stringify({
      patient_id: pid, medecin_id: medecinId, date_rdv: `${today}T15:30`, motif: 'Contrôle après traitement', priorite: 'urgent' }) });
    if (!r.ok) throw new Error(`Seeding an appointment failed: ${r.status} ${await r.text()}`);
  }
  consultationSeeded = true;
}

// Lab pass: one exam price and four exams at different stages for the
// long-name patient (unpaid, urgent waiting for analysis, priority sampled,
// result entered), created only if the patient has none.
let labExamId: number | null = null;
async function seedLabData(token: string): Promise<number> {
  if (labExamId) return labExamId;
  const H = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const rows = (x: any) => (Array.isArray(x) ? x : x.data ?? []);
  const pid = await longNamePatientId(token);
  const medecinId = rows(await (await fetch(`${BASE_URL}/api/medecins`, { headers: H })).json())[0]?.id;
  if (!medecinId) throw new Error('Seeding needs at least one doctor in the local database');
  const tarifs = rows(await (await fetch(`${BASE_URL}/api/facturation/tarifs`, { headers: H })).json());
  if (!tarifs.some((t: any) => t.libelle === 'Goutte épaisse')) {
    const r = await fetch(`${BASE_URL}/api/facturation/tarifs`, { method: 'POST', headers: H,
      body: JSON.stringify({ code: 'LAB-GE', libelle: 'Goutte épaisse', categorie: 'examen', montant: 2500 }) });
    if (!r.ok) throw new Error(`Seeding a tarif failed: ${r.status} ${await r.text()}`);
  }
  const mine = rows(await (await fetch(`${BASE_URL}/api/laboratoire?patient_id=${pid}`, { headers: H })).json());
  if (mine.length === 0) {
    const make = async (body: object, then: object[] = []) => {
      const r = await fetch(`${BASE_URL}/api/laboratoire`, { method: 'POST', headers: H,
        body: JSON.stringify({ patient_id: pid, demandeur_id: medecinId, ...body }) });
      if (!r.ok) throw new Error(`Seeding an exam failed: ${r.status} ${await r.text()}`);
      const ex = await r.json();
      for (const step of then) {
        const u = await fetch(`${BASE_URL}/api/laboratoire/${ex.id}`, { method: 'PUT', headers: H, body: JSON.stringify(step) });
        if (!u.ok) throw new Error(`Advancing an exam failed: ${u.status} ${await u.text()}`);
      }
    };
    await make({ type_examen: 'Goutte épaisse', montant: 2500 });
    await make({ type_examen: 'Numération formule sanguine (NFS) avec plaquettes', priorite: 'urgent' },
      [{ statut: 'prelevement' }, { statut: 'analyse' }]);
    await make({ type_examen: 'Glycémie à jeun', priorite: 'prioritaire' }, [{ statut: 'prelevement' }]);
    await make({ type_examen: 'Test de diagnostic rapide du paludisme (TDR)' },
      [{ statut: 'prelevement' }, { statut: 'analyse' },
       { statut: 'resultat', resultat: 'Positif à Plasmodium falciparum. Parasitémie estimée à 2 % des hématies, contrôle à J3 recommandé.' }]);
  }
  const all = rows(await (await fetch(`${BASE_URL}/api/laboratoire?patient_id=${pid}`, { headers: H })).json());
  const withResult = all.find((e: any) => e.statut === 'resultat') ?? all[0];
  return (labExamId = withResult.id);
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
        const target = p.path.includes(':longName')
          ? p.path.replace(':longName', String(await longNamePatientId((await getSession()).token)))
          : p.path;
        const labId = PASS_NAME === 'lab' ? await seedLabData((await getSession()).token) : null;
        const finalTarget = labId ? target.replace(':labExam', String(labId)) : target;
        if (PASS_NAME === 'consultation') await seedConsultationData((await getSession()).token);
        await page.goto(BASE_URL + finalTarget);
        await page.waitForLoadState('networkidle');
        if (p.action) await p.action(page);
        await page.waitForTimeout(500);
        await page.screenshot({ path: path.join(OUT_DIR, `${p.name}-${v.suffix}.png`), fullPage: true });
        expect(throttled, 'API rate-limited during capture: restart the local backend').toEqual([]);
        if (p.name === 'patient-detail') {
          await expect(page.locator('.patient-info h2')).toContainText(`${LONG_PRENOM} ${LONG_NOM}`);
        }
        expect(googleHits, 'fonts must be served by the app, not Google').toEqual([]);
        if (v.viewport.width < 768) {
          // Phones: the page itself must not scroll sideways (tables may, inside themselves).
          const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
          expect(overflow, 'horizontal page overflow (px) at phone width').toBeLessThanOrEqual(0);
          // Fixed chrome is outside scrollWidth: check the header controls directly.
          if (p.auth) {
            const offscreen = await page.evaluate(() =>
              [...document.querySelectorAll('.header-actions > *')]
                .filter((e) => e.getBoundingClientRect().right > window.innerWidth + 0.5)
                .map((e) => e.className || e.tagName));
            expect(offscreen, 'header controls pushed off-screen').toEqual([]);
          }
        }
      });
    }
  });
}
