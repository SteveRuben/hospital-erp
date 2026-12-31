/**
 * Core workflow — one patient's day, end to end, against a real stack.
 *
 *   reception → queue → consultation → lab (paid, analysed, validated)
 *   → invoice + payment → pharmacy (stock, dispensing) → cash close,
 *   then each role signs in through the browser and opens its page.
 *
 * Runs ONLY against a throwaway database freshly booted the way production
 * boots (migrate-bootstrap → prisma migrate deploy → server, which seeds the
 * demo accounts with the default password). CI does this in the e2e-core
 * job; locally:
 *
 *   E2E_CORE=1 E2E_BASE_URL=http://localhost:5077 npx playwright test e2e/core-workflow.spec.ts
 *
 * It writes data and changes the demo accounts' passwords, so it refuses to
 * run without E2E_CORE=1 or against a railway.app address.
 */
import { test, expect, request as pwRequest, type APIRequestContext, type Page } from '@playwright/test';

const BASE = process.env.E2E_BASE_URL || 'http://localhost:5077';
const SEED_PASSWORD = 'admin123'; // demo accounts on a fresh non-production database
const PASSWORD = 'Parcours-E2e-2027!';
const RUN = String(Date.now()).slice(-6);
const PATIENT = { nom: `PARCOURS${RUN}`, prenom: 'Awa' };

test.skip(process.env.E2E_CORE !== '1', 'Set E2E_CORE=1: this test needs a throwaway database.');
test.skip(/railway\.app/.test(BASE), 'Never against a deployed environment.');
test.describe.configure({ mode: 'serial' });

type Role = 'admin' | 'reception1' | 'dr.martin' | 'labo1' | 'comptable1' | 'pharma1';
const api: Partial<Record<Role, APIRequestContext>> = {};
const ids: Record<string, number> = {};

async function signIn(user: string, password: string): Promise<{ token?: string; status: number }> {
  const ctx = await pwRequest.newContext({ baseURL: BASE });
  const res = await ctx.post('/api/auth/login', { data: { username: user, password }, headers: { 'X-Auth-Mode': 'bearer' } });
  const body = await res.json().catch(() => ({}));
  await ctx.dispose();
  return { token: body.token, status: res.status() };
}

async function asUser(user: Role, token: string): Promise<APIRequestContext> {
  await api[user]?.dispose();
  api[user] = await pwRequest.newContext({ baseURL: BASE, extraHTTPHeaders: { Authorization: `Bearer ${token}` } });
  return api[user]!;
}

/** First sign-in of a seeded account: the app requires a new password. */
async function firstSignIn(user: Role, initial = SEED_PASSWORD): Promise<APIRequestContext> {
  const again = await signIn(user, PASSWORD);
  if (again.token) return asUser(user, again.token);
  const first = await signIn(user, initial);
  expect(first.status, `${user} signs in with the initial password`).toBe(200);
  const ctx = await asUser(user, first.token!);
  const blocked = await ctx.get('/api/patients');
  expect(blocked.status(), 'nothing works before the password is changed').toBe(403);
  const changed = await ctx.post('/api/auth/change-password', { data: { old_password: initial, new_password: PASSWORD } });
  expect(changed.status()).toBe(200);
  const fresh = await asUser(user, (await changed.json()).token);
  await fresh.post('/api/auth/dismiss-onboarding');
  return fresh;
}

async function ok<T = any>(res: Awaited<ReturnType<APIRequestContext['get']>>, status = 200): Promise<T> {
  const text = await res.text();
  expect(res.status(), `${res.url()} → ${text.slice(0, 300)}`).toBe(status);
  return JSON.parse(text) as T;
}

test.afterAll(async () => { for (const c of Object.values(api)) await c?.dispose(); });

test('first sign-in: each role must change its password', async () => {
  for (const u of ['admin', 'reception1', 'dr.martin', 'labo1', 'comptable1'] as Role[]) await firstSignIn(u);
  // There is no seeded pharmacist: the admin creates one, as on a real first day.
  const created = await api.admin!.post('/api/auth/users', { data: { username: 'pharma1', password: 'Pharma-Initial-1', role: 'pharmacien', nom: 'Kamga', prenom: 'Ali' } });
  expect([201, 400]).toContain(created.status()); // 400 = already there from an earlier local run
  await firstSignIn('pharma1', 'Pharma-Initial-1');
});

test('reception registers the patient and puts her in the queue', async () => {
  const services = await ok<Array<{ id: number }>>(await api.reception1!.get('/api/services'));
  ids.service = services[0].id;
  const patient = await ok(await api.reception1!.post('/api/patients', { data: { ...PATIENT, sexe: 'F', age_estime: 30 } }), 201);
  ids.patient = patient.id;
  const entry = await ok(await api.reception1!.post('/api/file-attente', { data: { patient_id: ids.patient, service_id: ids.service } }), 201);
  ids.queue = entry.id;
  const queue = await ok<Array<{ id: number; statut: string }>>(await api.reception1!.get('/api/file-attente'));
  expect(queue.find(q => q.id === ids.queue)?.statut, "she is in today's queue").toBe('en_attente');
});

test('the doctor takes her, consults and orders a lab test', async () => {
  const doc = api['dr.martin']!;
  await ok(await doc.put(`/api/file-attente/${ids.queue}/statut`, { data: { statut: 'en_cours' } }));
  const medecins = await ok<Array<{ id: number; nom: string }>>(await doc.get('/api/medecins'));
  const martin = medecins.find(m => m.nom === 'Martin')!;
  const consult = await ok(await doc.post('/api/consultations', { data: { patient_id: ids.patient, medecin_id: martin.id, service_id: ids.service, motif: 'Fièvre', diagnostic: 'Paludisme suspecté' } }), 201);
  ids.consultation = consult.id;
  const exam = await ok(await doc.post('/api/laboratoire', { data: { patient_id: ids.patient, type_examen: 'Goutte épaisse', montant: 2000, consultation_id: ids.consultation } }), 201);
  ids.exam = exam.id;
  expect(exam.statut, 'an ordered test waits for payment').toBe('a_payer');
});

test('reception takes the lab payment; the lab analyses and validates', async () => {
  const paid = await ok(await api.reception1!.post(`/api/laboratoire/${ids.exam}/marquer-paye`, { data: { mode_paiement: 'especes' } }));
  expect(paid.statut, 'payment sends the test to sampling').toBe('prelevement');
  const lab = api.labo1!;
  await ok(await lab.put(`/api/laboratoire/${ids.exam}`, { data: { statut: 'analyse' } }));
  await ok(await lab.put(`/api/laboratoire/${ids.exam}`, { data: { statut: 'resultat', resultat: 'Positif (P. falciparum)' } }));
  await ok(await lab.put(`/api/laboratoire/${ids.exam}`, { data: { statut: 'valide' } }));
  const history = await ok(await api['dr.martin']!.get(`/api/patients/${ids.patient}/historique`));
  expect(JSON.stringify(history), 'the doctor sees the result in her history').toContain('Positif (P. falciparum)');
  await ok(await api['dr.martin']!.put(`/api/file-attente/${ids.queue}/statut`, { data: { statut: 'termine' } }));
});

test('the cashier invoices the consultation and takes the payment', async () => {
  const cash = api.comptable1!;
  const invoice = await ok(await cash.post('/api/facturation/factures', { data: { patient_id: ids.patient, lignes: [{ libelle: 'Consultation', quantite: 1, prix_unitaire: 5000 }] } }), 201);
  ids.invoice = invoice.id;
  await ok(await cash.post('/api/facturation/paiements', { data: { facture_id: ids.invoice, montant: 5000, mode_paiement: 'especes' } }), 201);
  const invoices = await ok<Array<{ id: number; statut: string }>>(await cash.get('/api/facturation/factures'));
  expect(invoices.find(f => f.id === ids.invoice)?.statut, 'the invoice is settled').toBe('payee');
});

test('the pharmacy stocks the drug and dispenses it', async () => {
  const ph = api.pharma1!;
  const drug = await ok(await ph.post('/api/pharmacie/medicaments', { data: { nom: `Artéméther ${RUN}`, prix_unitaire: 1500 } }), 201);
  ids.drug = drug.id;
  await ok(await ph.post('/api/pharmacie/stock', { data: { medicament_id: ids.drug, quantite: 10, lot: `L${RUN}` } }), 201);
  await ok(await ph.post('/api/pharmacie/dispensations', { data: { patient_id: ids.patient, medicament_id: ids.drug, quantite_delivree: 2 } }), 201);
  const stock = await ok<Array<{ medicament_id: number; quantite: number }>>(await ph.get('/api/pharmacie/stock'));
  expect(stock.find(s => s.medicament_id === ids.drug)?.quantite, '2 of 10 dispensed').toBe(8);
});

test('dispensing more than the stock is refused, and nothing is billed', async () => {
  const ph = api.pharma1!;
  const res = await ph.post('/api/pharmacie/dispensations', { data: { patient_id: ids.patient, medicament_id: ids.drug, quantite_delivree: 50 } });
  expect(res.status(), 'only 8 left').toBe(409);
  const stock = await ok<Array<{ medicament_id: number; quantite: number }>>(await ph.get('/api/pharmacie/stock'));
  expect(stock.find(s => s.medicament_id === ids.drug)?.quantite, 'stock untouched').toBe(8);
});

test('a dispensing larger than one batch draws from the next batch', async () => {
  const ph = api.pharma1!;
  await ok(await ph.post('/api/pharmacie/stock', { data: { medicament_id: ids.drug, quantite: 5, lot: `M${RUN}` } }), 201);
  await ok(await ph.post('/api/pharmacie/dispensations', { data: { patient_id: ids.patient, medicament_id: ids.drug, quantite_delivree: 10 } }), 201);
  const stock = await ok<Array<{ medicament_id: number; quantite: number }>>(await ph.get('/api/pharmacie/stock'));
  const left = stock.filter(s => s.medicament_id === ids.drug).reduce((n, s) => n + s.quantite, 0);
  expect(left, '8 + 5 − 10').toBe(3);
});

test("the cash desk balance holds the day's takings and closes", async () => {
  const cash = api.comptable1!;
  const before = await ok<{ recettes: number; solde: number }>(await cash.get('/api/finances/caisse'));
  // Consultation 5 000 + lab test 2 000 + 12 tablets × 1 500, all collected today.
  const recettes = await ok<Array<{ patient_id: number | null; montant: string | number }>>(await cash.get('/api/finances/recettes'));
  const hers = recettes.filter(r => r.patient_id === ids.patient).reduce((s, r) => s + Number(r.montant), 0);
  expect(hers, "her day's takings").toBe(25000);
  const closed = await cash.post('/api/finances/caisse/cloture', { data: { solde_compte: before.solde } });
  // 409 when an earlier local run already closed today; CI's database is fresh.
  expect([201, 409]).toContain(closed.status());
  if (closed.status() === 201) expect(Number((await closed.json()).ecart), 'counted = expected').toBe(0);
});

test('a payment taken after closing counts towards the next closing', async () => {
  const cash = api.comptable1!;
  const closures = await ok<Array<{ solde_compte?: string | number; soldeCompte?: string | number }>>(await cash.get('/api/finances/caisse/clotures'));
  const counted = Number(closures[0].solde_compte ?? closures[0].soldeCompte);
  await ok(await cash.post('/api/finances/recettes', { data: { patient_id: ids.patient, type_acte: 'Certificat médical', montant: 1000, mode_paiement: 'especes' } }), 201);
  const after = await ok<{ report: number; recettes: number; solde: number }>(await cash.get('/api/finances/caisse'));
  expect(after.report, 'carried over: what was counted at closing').toBe(counted);
  expect(after.recettes, 'only what came in since closing').toBe(1000);
  expect(after.solde).toBe(counted + 1000);
});

async function browserSignIn(page: Page, user: string) {
  await page.goto(`${BASE}/login`);
  await page.locator('input.form-input').first().fill(user);
  await page.locator('input.login-pwd-input').fill(PASSWORD);
  await page.locator('button.login-submit').click();
  await page.waitForURL(u => !u.pathname.startsWith('/login'), { timeout: 15000 });
}

// ── Appointments ────────────────────────────────────────────────────────────

/** A Monday at least a week ahead, as YYYY-MM-DD. */
function nextMonday(): string {
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + 7 + ((8 - d.getUTCDay()) % 7 || 7));
  return d.toISOString().slice(0, 10);
}
const MONDAY = nextMonday();

test("the doctor publishes Monday hours; reception sees the free slots", async () => {
  const medecins = await ok<Array<{ id: number; nom: string }>>(await api.admin!.get('/api/medecins'));
  ids.doctor = medecins.find(m => m.nom === 'Martin')!.id;
  await ok(await api['dr.martin']!.put(`/api/medecin-agenda/${ids.doctor}/disponibilites`, { data: [{ jour_semaine: 1, heure_debut: '08:00', heure_fin: '12:00' }] }));
  const free = await ok<{ creneaux: string[] }>(await api.reception1!.get(`/api/medecin-agenda/${ids.doctor}/creneaux?date=${MONDAY}`));
  expect(free.creneaux).toEqual(expect.arrayContaining(['08:00', '10:30', '11:30']));
  expect(free.creneaux).not.toContain('12:00');
});

test('reception books Monday 10:30: stored in hospital time, the slot is taken', async () => {
  const rdv = await ok(await api.reception1!.post('/api/rendezvous', { data: { patient_id: ids.patient, medecin_id: ids.doctor, service_id: ids.service, date_rdv: `${MONDAY}T10:30`, motif: 'Contrôle paludisme' } }), 201);
  ids.rdv = rdv.id;
  expect(rdv.date_rdv, '10:30 at UTC+1').toBe(`${MONDAY}T09:30:00.000Z`);
  const free = await ok<{ creneaux: string[] }>(await api.reception1!.get(`/api/medecin-agenda/${ids.doctor}/creneaux?date=${MONDAY}`));
  expect(free.creneaux).not.toContain('10:30');
});

test('the same doctor cannot be booked twice at the same time', async () => {
  const other = await ok(await api.reception1!.post('/api/patients', { data: { nom: `DOUBLON${RUN}`, prenom: 'Ama', sexe: 'F', age_estime: 25 } }), 201);
  ids.other = other.id;
  for (const time of ['10:30', '10:45']) {
    const res = await api.reception1!.post('/api/rendezvous', { data: { patient_id: ids.other, medecin_id: ids.doctor, date_rdv: `${MONDAY}T${time}` } });
    expect(res.status(), `${time} overlaps 10:30`).toBe(409);
  }
  await ok(await api.reception1!.post('/api/rendezvous', { data: { patient_id: ids.other, medecin_id: ids.doctor, date_rdv: `${MONDAY}T11:00` } }), 201);
});

test("a booking outside the doctor's hours is refused", async () => {
  const res = await api.reception1!.post('/api/rendezvous', { data: { patient_id: ids.other, medecin_id: ids.doctor, date_rdv: `${MONDAY}T15:00` } });
  expect(res.status()).toBe(400);
});

test('two desks booking the same slot at the same instant: only one gets it', async () => {
  // The route checks first and writes after; without a database guard both
  // requests pass the check before either has written.
  // Every free slot of the morning (10:30 and 11:00 are booked above).
  for (const time of ['08:00', '08:30', '09:00', '09:30', '10:00', '11:30']) {
    const both = await Promise.all([ids.patient, ids.other].map(pid =>
      api.reception1!.post('/api/rendezvous', { data: { patient_id: pid, medecin_id: ids.doctor, date_rdv: `${MONDAY}T${time}` } })));
    expect(both.map(r => r.status()).sort(), `${time}: one booking, one refusal`).toEqual([201, 409]);
  }
});

test('moving an appointment onto a taken slot is refused', async () => {
  const res = await api.reception1!.put(`/api/rendezvous/${ids.rdv}`, { data: { patient_id: ids.patient, medecin_id: ids.doctor, date_rdv: `${MONDAY}T11:00` } });
  expect(res.status(), '11:00 is the other booking').toBe(409);
  // Keeping its own time is not a conflict with itself.
  await ok(await api.reception1!.put(`/api/rendezvous/${ids.rdv}`, { data: { patient_id: ids.patient, medecin_id: ids.doctor, date_rdv: `${MONDAY}T10:30`, motif: 'Contrôle paludisme' } }));
});

test('the portal offers the doctor\'s real free times, each with its doctor', async () => {
  type Slot = { heure: string; medecin_id: number | null };
  // That Monday's morning is fully booked by now.
  expect(await ok<Slot[]>(await api.reception1!.get(`/api/portail/disponibilites?date=${MONDAY}`))).toEqual([]);
  // The next Monday: his whole morning, nothing after noon.
  const [y, m, d] = MONDAY.split('-').map(Number);
  const following = new Date(Date.UTC(y, m - 1, d + 7)).toISOString().slice(0, 10);
  const slots = await ok<Slot[]>(await api.reception1!.get(`/api/portail/disponibilites?date=${following}`));
  expect(slots.map(s => s.heure)).toEqual(['08:00', '08:30', '09:00', '09:30', '10:00', '10:30', '11:00', '11:30']);
  expect(slots.every(s => s.medecin_id === ids.doctor)).toBe(true);
});

test('search engines and agents read the hospital and how to book, without JavaScript', async ({ request }) => {
  const html = await (await request.get(`${BASE}/`)).text();
  expect(html).toMatch(/<title>[^<]+— Prendre rendez-vous en ligne/);
  expect(html).toContain('<meta name="description"');
  expect(html).toContain('"@type":"Hospital"');
  expect(html).toContain('Prochain créneau libre');
  const staff = await request.get(`${BASE}/app/patients`);
  expect(staff.headers()['x-robots-tag']).toBe('noindex, nofollow');
  expect(await (await request.get(`${BASE}/robots.txt`)).text()).toContain('Disallow: /app');
  expect(await (await request.get(`${BASE}/llms.txt`)).text()).toContain('/api/portail/disponibilites');
});

test('an appointment goes planned → confirmed → in progress → done, and not back', async () => {
  await ok(await api.reception1!.put(`/api/rendezvous/${ids.rdv}/statut`, { data: { statut: 'confirme' } }));
  await ok(await api['dr.martin']!.put(`/api/rendezvous/${ids.rdv}/statut`, { data: { statut: 'en_cours' } }));
  await ok(await api['dr.martin']!.put(`/api/rendezvous/${ids.rdv}/statut`, { data: { statut: 'termine' } }));
  expect((await api['dr.martin']!.put(`/api/rendezvous/${ids.rdv}/statut`, { data: { statut: 'planifie' } })).status()).toBe(400);
});

// ── Admissions ──────────────────────────────────────────────────────────────

test('the doctor admits the patient to a free bed; the bed is occupied', async () => {
  await ok(await api.admin!.put(`/api/services/${ids.service}`, { data: { prix: 15000 } }));
  const ward = await ok(await api.admin!.post('/api/lits/pavillons', { data: { nom: `Pavillon ${RUN}`, service_id: ids.service, capacite: 2 } }), 201);
  const bed = await ok(await api.admin!.post('/api/lits', { data: { pavillon_id: ward.id, numero: `${RUN}-1`, type_lit: 'standard' } }), 201);
  ids.bed = bed.id;
  const stay = await ok(await api['dr.martin']!.post('/api/lits/hospitalisations', { data: { patient_id: ids.patient, lit_id: ids.bed, medecin_id: ids.doctor, service_id: ids.service, motif: 'Paludisme grave' } }), 201);
  ids.stay = stay.id;
  const beds = await ok<Array<{ id: number; statut: string }>>(await api.admin!.get('/api/lits'));
  expect(beds.find(b => b.id === ids.bed)?.statut).toBe('occupe');
});

test('a second patient cannot take an occupied bed', async () => {
  const res = await api['dr.martin']!.post('/api/lits/hospitalisations', { data: { patient_id: ids.other, lit_id: ids.bed, service_id: ids.service, motif: 'Même lit' } });
  expect(res.status()).toBe(409);
});

test('a patient already in hospital cannot be admitted again', async () => {
  const res = await api['dr.martin']!.post('/api/lits/hospitalisations', { data: { patient_id: ids.patient, service_id: ids.service, motif: 'Deux fois' } });
  expect(res.status()).toBe(409);
});

test('browser: the doctor sees the patient on the beds page', async ({ page }) => {
  const crashes: string[] = [];
  page.on('pageerror', e => crashes.push(e.message));
  await browserSignIn(page, 'dr.martin');
  await page.goto(`${BASE}/app/lits`);
  await page.waitForLoadState('networkidle');
  await page.getByRole('tab').nth(1).click(); // admissions tab
  await expect(page.getByText(PATIENT.nom).first()).toBeVisible();
  expect(await page.locator('body').innerText()).not.toMatch(/Invalid Date|NaN/);
  expect(crashes).toEqual([]);
});

test('discharge frees the bed and bills the night', async () => {
  const out = await ok(await api['dr.martin']!.put(`/api/lits/hospitalisations/${ids.stay}/sortie`, { data: {} }));
  expect(out.statut).toBe('sortie');
  const beds = await ok<Array<{ id: number; statut: string }>>(await api.admin!.get('/api/lits'));
  expect(beds.find(b => b.id === ids.bed)?.statut).toBe('disponible');
  // Billing runs just after the answer.
  await expect.poll(async () => {
    const recettes = await ok<Array<{ patient_id: number | null; montant: string | number; source_kind?: string }>>(await api.comptable1!.get('/api/finances/recettes'));
    return recettes.filter(r => r.patient_id === ids.patient && r.source_kind === 'hospitalisation').map(r => Number(r.montant));
  }, { timeout: 5000 }).toEqual([15000]);
});

test('a second discharge is refused', async () => {
  const res = await api['dr.martin']!.put(`/api/lits/hospitalisations/${ids.stay}/sortie`, { data: {} });
  expect(res.status()).toBe(409);
});

// ── Browser: each role opens its page and sees the patient ─────────────────


const NEXT = { nom: `ATTENTE${RUN}`, prenom: 'Koffi' }; // still waiting: the queue page shows only those

const SCREENS: Array<{ user: Role; path: () => string; name: string; expectText?: string | null; before?: () => Promise<void>; action?: (page: Page) => Promise<void> }> = [
  { user: 'reception1', path: () => `/app/patients/${ids.patient}`, name: 'patient record' },
  {
    user: 'reception1', path: () => '/app/file-attente', name: 'queue', expectText: NEXT.nom,
    before: async () => {
      const p = await ok(await api.reception1!.post('/api/patients', { data: { ...NEXT, sexe: 'M', age_estime: 52 } }), 201);
      await ok(await api.reception1!.post('/api/file-attente', { data: { patient_id: p.id, service_id: ids.service } }), 201);
    },
  },
  { user: 'dr.martin', path: () => '/app/consultations', name: 'consultations' },
  { user: 'labo1', path: () => '/app/laboratoire', name: 'lab' },
  // Opens on "to collect", empty for her once paid: her invoice is on the second tab.
  { user: 'comptable1', path: () => '/app/facturation', name: 'billing', action: async (page) => { await page.getByRole('tab').nth(1).click(); await page.waitForLoadState('networkidle'); } },
  { user: 'comptable1', path: () => '/app/finances', name: 'cash desk', expectText: null },
  // Opens on the catalogue; the dispensing history (4th tab) names the patient.
  { user: 'pharma1', path: () => '/app/pharmacie', name: 'pharmacy', action: async (page) => { await expect(page.getByText(`Artéméther ${RUN}`).first()).toBeVisible(); await page.getByRole('tab').nth(3).click(); await page.waitForLoadState('networkidle'); } },
];

for (const s of SCREENS) {
  test(`browser: ${s.user} opens the ${s.name}`, async ({ page }) => {
    const crashes: string[] = [];
    page.on('pageerror', e => crashes.push(`page error: ${e.message}`));
    page.on('response', r => { if (r.url().includes('/api/') && r.status() >= 500) crashes.push(`${r.status()} ${r.url()}`); });
    await s.before?.();
    await browserSignIn(page, s.user);
    await page.goto(`${BASE}${s.path()}`);
    await page.waitForLoadState('networkidle');
    await s.action?.(page);
    const expected = s.expectText === undefined ? PATIENT.nom : s.expectText;
    if (expected) await expect(page.getByText(expected, { exact: false }).first(), 'the patient shows').toBeVisible();
    const text = await page.locator('body').innerText();
    expect(text, 'no broken dates or numbers').not.toMatch(/Invalid Date|NaN/);
    expect(crashes, 'no crash, no server error').toEqual([]);
  });
}
