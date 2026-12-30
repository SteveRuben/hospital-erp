/**
 * UI refresh — before/after screenshots of the pages a refresh pass touches.
 *
 *   UI_SHOTS=before|after UI_PASS=reception|consultation|lab|caisse|clinique|admin|5c E2E_USER=admin E2E_PASS=... \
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
  caisse: [
    { name: 'facturation', path: '/app/facturation', auth: true },
    { name: 'facturation-factures', path: '/app/facturation', auth: true, action: async (page) => { await page.locator('.tabs .tab-item').nth(1).click(); await page.waitForLoadState('networkidle'); } },
    {
      name: 'facturation-detail', path: '/app/facturation', auth: true,
      action: async (page) => { await page.locator('.tabs .tab-item').nth(1).click(); await page.waitForLoadState('networkidle'); await page.locator('tbody tr').first().click(); await page.waitForLoadState('networkidle'); },
    },
    { name: 'facture-form', path: '/app/facturation/factures/nouvelle', auth: true },
    { name: 'finances', path: '/app/finances', auth: true },
    { name: 'finances-sorties', path: '/app/finances', auth: true, action: async (page) => { await page.locator('.tabs .tab-item').nth(2).click(); await page.waitForLoadState('networkidle'); } },
    { name: 'pharmacie', path: '/app/pharmacie', auth: true },
    { name: 'pharmacie-stock', path: '/app/pharmacie', auth: true, action: async (page) => { await page.locator('.tabs .tab-item').nth(1).click(); await page.waitForLoadState('networkidle'); } },
    { name: 'pharmacie-alertes', path: '/app/pharmacie', auth: true, action: async (page) => { await page.locator('.tabs .tab-item').nth(4).click(); await page.waitForLoadState('networkidle'); } },
  ],
  // Pass 5a: the remaining clinical pages, plus the medicine and price forms
  // left over from the cash desk pass.
  clinique: [
    { name: 'garde', path: '/app/garde', auth: true },
    { name: 'imagerie', path: '/app/imagerie', auth: true },
    { name: 'lits', path: '/app/lits', auth: true },
    { name: 'admission-form', path: '/app/lits/admission', auth: true },
    { name: 'visites', path: '/app/visites', auth: true },
    { name: 'orders', path: '/app/orders', auth: true },
    { name: 'programmes', path: '/app/programmes', auth: true },
    { name: 'medecins', path: '/app/medecins', auth: true },
    { name: 'medecin-form', path: '/app/medecins/nouveau', auth: true },
    { name: 'agenda-medecin', path: '/app/medecins/1/agenda', auth: true },
    { name: 'listes-patients', path: '/app/listes-patients', auth: true },
    { name: 'recherche', path: '/app/recherche?q=Mbarga', auth: true },
    { name: 'patient-merge', path: '/app/patient-merge', auth: true },
    { name: 'medicament-form', path: '/app/pharmacie/nouveau', auth: true },
    { name: 'tarif-form', path: '/app/facturation/tarifs/nouveau', auth: true },
  ],
  admin: [
    { name: 'configuration', path: '/app/configuration', auth: true },
    { name: 'parametres-generaux', path: '/app/parametres-generaux', auth: true },
    { name: 'impressions', path: '/app/impressions', auth: true },
    { name: 'listes-reference', path: '/app/listes-reference', auth: true },
    { name: 'services', path: '/app/services', auth: true },
    { name: 'service-form', path: '/app/services/nouveau', auth: true },
    { name: 'facilities', path: '/app/facilities', auth: true },
    { name: 'assurances', path: '/app/assurances', auth: true },
    { name: 'assurance-form', path: '/app/assurances/nouvelle', auth: true },
    { name: 'utilisateurs', path: '/app/utilisateurs', auth: true },
    { name: 'utilisateur-form', path: '/app/utilisateurs/nouveau', auth: true },
    { name: 'habilitations', path: '/app/habilitations', auth: true },
    { name: 'securite', path: '/app/securite', auth: true },
    { name: 'catalogue-examens', path: '/app/catalogue-examens', auth: true },
    { name: 'concepts', path: '/app/concepts', auth: true },
    { name: 'import', path: '/app/import', auth: true },
  ],
  '5c': [
    { name: 'landing', path: '/', auth: false },
    { name: 'portail', path: '/portail', auth: false },
    { name: 'profil', path: '/app/profil', auth: true },
    { name: 'change-password', path: '/change-password', auth: true },
    { name: 'rapports', path: '/app/rapports', auth: true },
    { name: 'chat', path: '/app/chat', auth: true },
    { name: 'formulaires', path: '/app/formulaires', auth: true },
    { name: 'documentation', path: '/app/documentation', auth: true },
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
    headers: { 'Content-Type': 'application/json', 'X-Auth-Mode': 'bearer' },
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

// Cash desk pass: a two-line invoice with one partial payment, one cash
// entry, one expense, one cash withdrawal, and a medicine with a lot under
// its minimum, created only if missing (keyed on the invoice notes and the
// medicine name).
let caisseSeeded = false;
async function seedCaisseData(token: string): Promise<void> {
  if (caisseSeeded) return;
  const H = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  const rows = (x: any) => (Array.isArray(x) ? x : x.data ?? []);
  const call = async (method: string, url: string, body?: object) => {
    const r = await fetch(`${BASE_URL}${url}`, { method, headers: H, body: body ? JSON.stringify(body) : undefined });
    if (!r.ok) throw new Error(`Seeding ${method} ${url} failed: ${r.status} ${await r.text()}`);
    return r.json();
  };
  const pid = await longNamePatientId(token);
  const factures = rows(await call('GET', '/api/facturation/factures'));
  if (!factures.some((f: any) => f.notes === 'UI seed')) {
    const f = await call('POST', '/api/facturation/factures', { patient_id: pid, notes: 'UI seed', lignes: [
      { libelle: 'Consultation de médecine générale', quantite: 1, prix_unitaire: 5000 },
      { libelle: 'Goutte épaisse', quantite: 2, prix_unitaire: 2500 }] });
    await call('POST', '/api/facturation/paiements', { facture_id: f.id, montant: 4000, mode_paiement: 'mobile_money', reference: 'MM-2026-1229-0042' });
    await call('POST', '/api/finances/recettes', { patient_id: pid, type_acte: 'CONSULTATION', montant: 5000, mode_paiement: 'especes', description: 'UI seed' });
    await call('POST', '/api/finances/depenses', { type_depense: 'CONSO_MED', nature: 'Gants et compresses', montant: 12000, fournisseur: 'Pharmacie centrale de Douala' });
    await call('POST', '/api/finances/sorties-fonds', { montant: 3000, motif: 'Achat carburant ambulance', beneficiaire: 'Chauffeur de garde' });
  }
  const meds = rows(await call('GET', '/api/pharmacie/medicaments'));
  if (!meds.some((m: any) => m.nom === 'Artéméther-luméfantrine 20/120 mg')) {
    const m = await call('POST', '/api/pharmacie/medicaments', { nom: 'Artéméther-luméfantrine 20/120 mg', dci: 'Artemether + lumefantrine', forme: 'Comprimé', dosage_standard: '4 cp x 2/j pendant 3 j', categorie: 'Antipaludiques', prix_unitaire: 1500 });
    const p = await call('POST', '/api/pharmacie/medicaments', { nom: 'Paracétamol 500 mg', dci: 'Paracétamol', forme: 'Comprimé', categorie: 'Antalgiques', prix_unitaire: 50 });
    await call('POST', '/api/pharmacie/stock', { medicament_id: m.id, lot: 'AL-2405', quantite: 6, quantite_min: 20, date_expiration: '2027-01-15', fournisseur: 'CENAME' });
    await call('POST', '/api/pharmacie/stock', { medicament_id: p.id, lot: 'PCM-118', quantite: 400, quantite_min: 100, date_expiration: '2028-06-30', fournisseur: 'CENAME' });
    await call('POST', '/api/pharmacie/mouvements', { medicament_id: p.id, type_mouvement: 'sortie', quantite: 20, lot: 'PCM-118', motif: 'Service de pédiatrie' });
  }
  caisseSeeded = true;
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
        if (PASS_NAME === 'caisse') await seedCaisseData((await getSession()).token);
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
