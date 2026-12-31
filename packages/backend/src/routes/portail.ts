import { Router, Response, Request } from 'express';
import crypto from 'crypto';
import { prisma } from '../config/db.js';
import jwt from 'jsonwebtoken';
import rateLimit from 'express-rate-limit';

const router = Router();
import { validate, requestOtpSchema, verifyOtpSchema, bookRendezVousPortalSchema } from '../middleware/validation.js';
import { sendSms, sendEmail } from '../services/notification.js';
import { checkMedecinAvailability, findRdvConflict, isSlotTakenError } from '../services/medecin-availability.js';
import { openSlotsForDay, nextOpenSlot } from '../services/portal-availability.js';
import { countFunnel, funnelReport, CLIENT_STEPS } from '../services/portal-funnel.js';
import { authenticate, authorize } from '../middleware/auth.js';

// Portal tokens get their own key, derived from JWT_SECRET, and their own
// audience: a staff token cannot be replayed here and a portal token cannot
// be forged with the staff key. (middleware/auth.ts stops the process in
// production when JWT_SECRET is unset.)
const PORTAL_KEY = crypto.createHmac('sha256', process.env.JWT_SECRET || 'hospital_secret_key_2024').update('hospital-erp/portal-token/v1').digest();
const PORTAL_AUDIENCE = 'hospital-erp-portal';

// One-time codes, in memory like the rate limiters (one backend instance).
const otpStore = new Map<string, { code: string; patientId: number; expires: number; attempts: number }>();
const OTP_TTL_MS = 5 * 60 * 1000;

// Codes asked for one contact, from any address: stops SMS flooding a
// patient and restarting the 5-guesses-per-code count at will.
const CONTACT_WINDOW_MS = 15 * 60 * 1000;
const CONTACT_MAX_CODES = 3;
const codesByContact = new Map<string, number[]>();
function contactAllowed(contact: string, now = Date.now()): boolean {
  const recent = (codesByContact.get(contact) ?? []).filter(t => now - t < CONTACT_WINDOW_MS);
  if (recent.length >= CONTACT_MAX_CODES) { codesByContact.set(contact, recent); return false; }
  recent.push(now);
  codesByContact.set(contact, recent);
  if (codesByContact.size > 50_000) {
    for (const [k, v] of codesByContact) if (v.every(t => now - t >= CONTACT_WINDOW_MS)) codesByContact.delete(k);
  }
  return true;
}

const otpRequestLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Trop de demandes de code, réessayez dans 15 minutes' },
});

// Rate limit on OTP verification (brute-force protection)
const otpVerifyLimiter = rateLimit({
  windowMs: 5 * 60 * 1000, // 5 minutes
  max: 5, // max 5 attempts per IP per 5 min
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: 'Trop de tentatives, réessayez dans 5 minutes' },
});

// Same answer whether or not the contact belongs to a patient.
const CODE_SENT = { message: 'Si ce contact correspond à un dossier, un code vient d\'y être envoyé.' };

// Request OTP
router.post('/request-otp', otpRequestLimiter, validate(requestOtpSchema), async (req: Request, res: Response): Promise<void> => {
  try {
    const { contact } = req.body as { contact: string };
    if (!contactAllowed(contact)) { res.status(429).json({ error: 'Trop de demandes de code pour ce contact, réessayez dans 15 minutes' }); return; }

    const patient = await prisma.patient.findFirst({
      where: {
        archived: false,
        OR: [{ telephone: contact }, { email: contact }],
      },
      select: { id: true },
    });
    if (!patient) { res.json(CODE_SENT); return; }

    const code = String(crypto.randomInt(100000, 1000000)); // 6 digits, cryptographically secure
    otpStore.set(contact, { code, patientId: patient.id, expires: Date.now() + OTP_TTL_MS, attempts: 0 });

    const text = `Votre code de connexion au portail patient : ${code} (valable 5 minutes). Ne le communiquez à personne.`;
    const result = contact.includes('@')
      ? await sendEmail(contact, 'Code de connexion au portail patient', `<p>${text}</p>`)
      : await sendSms(contact, text);
    if (!result.success) console.error('[PORTAIL] code delivery failed for patient', patient.id);

    res.json(CODE_SENT);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Erreur serveur' }); }
});

const sameCode = (a: string, b: string) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

// Verify OTP — rate-limited + max attempts per OTP
router.post('/verify-otp', otpVerifyLimiter, validate(verifyOtpSchema), async (req: Request, res: Response): Promise<void> => {
  try {
    const { contact, code } = req.body;
    const stored = otpStore.get(contact);

    if (!stored || stored.expires < Date.now()) {
      otpStore.delete(contact);
      res.status(401).json({ error: 'Code expiré ou invalide' });
      return;
    }

    // Max 5 attempts per OTP before invalidation
    stored.attempts++;
    if (stored.attempts > 5) {
      otpStore.delete(contact);
      res.status(401).json({ error: 'Trop de tentatives, demandez un nouveau code' });
      return;
    }

    if (!sameCode(stored.code, String(code))) { res.status(401).json({ error: 'Code incorrect' }); return; }

    otpStore.delete(contact);
    const token = jwt.sign(
      { patientId: stored.patientId, type: 'portal' },
      PORTAL_KEY,
      { algorithm: 'HS256', expiresIn: '1h', issuer: 'hospital-erp', audience: PORTAL_AUDIENCE }
    );

    const patient = await prisma.patient.findUnique({
      where: { id: stored.patientId },
      select: { id: true, nom: true, prenom: true, telephone: true, email: true },
    });
    res.json({ token, patient });
  } catch (err) { res.status(500).json({ error: 'Erreur serveur' }); }
});

// Middleware for portal auth — SECURITY: pin algorithm to HS256
const portalAuth = (req: Request, res: Response, next: () => void) => {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) { res.status(401).json({ error: 'Token requis' }); return; }
  try {
    const decoded = jwt.verify(token, PORTAL_KEY, { algorithms: ['HS256'], issuer: 'hospital-erp', audience: PORTAL_AUDIENCE }) as { patientId: number; type: string };
    if (decoded.type !== 'portal' || !Number.isInteger(decoded.patientId)) { res.status(401).json({ error: 'Token invalide' }); return; }
    (req as any).patientId = decoded.patientId;
    next();
  } catch { res.status(401).json({ error: 'Token expiré' }); }
};

// Get my appointments
router.get('/mes-rdv', portalAuth, async (req: Request, res: Response): Promise<void> => {
  try {
    const rows = await prisma.rendezVous.findMany({
      where: { patientId: (req as any).patientId },
      orderBy: { dateRdv: 'desc' },
      include: {
        medecin: { select: { nom: true, prenom: true, specialite: true } },
        service: { select: { nom: true } },
      },
    });
    res.json(rows.map(r => ({
      ...r,
      medecin_nom: r.medecin?.nom ?? null,
      medecin_prenom: r.medecin?.prenom ?? null,
      specialite: r.medecin?.specialite ?? null,
      service_nom: r.service?.nom ?? null,
    })));
  } catch (err) { res.status(500).json({ error: 'Erreur serveur' }); }
});

// Get available slots
router.get('/creneaux', async (req: Request, res: Response): Promise<void> => {
  try {
    const { service_id, date } = req.query;
    if (!date) { res.status(400).json({ error: 'Date requise' }); return; }
    // Times only, for older pages; /disponibilites also says which doctor.
    const slots = await openSlotsForDay(String(date), service_id ? Number(service_id) : undefined);
    res.json(slots.map(s => s.heure));
  } catch (err) { res.status(500).json({ error: 'Erreur serveur' }); }
});

// Free times of a day, each with the doctor who takes it (public).
router.get('/disponibilites', async (req: Request, res: Response): Promise<void> => {
  try {
    const { service_id, date } = req.query;
    if (!date) { res.status(400).json({ error: 'Date requise' }); return; }
    res.json(await openSlotsForDay(String(date), service_id ? Number(service_id) : undefined));
  } catch (err) { res.status(500).json({ error: 'Erreur serveur' }); }
});

// The first free slot in the next 14 days, or null (public; front page).
router.get('/prochain-creneau', async (req: Request, res: Response): Promise<void> => {
  try {
    const { service_id } = req.query;
    res.json(await nextOpenSlot(service_id ? Number(service_id) : undefined));
  } catch (err) { res.status(500).json({ error: 'Erreur serveur' }); }
});

// Booking funnel. Anyone may report a step (counters only, no personal data).
const funnelLimiter = rateLimit({ windowMs: 60_000, max: 30, standardHeaders: true, legacyHeaders: false });
router.post('/funnel', funnelLimiter, async (req: Request, res: Response): Promise<void> => {
  const etape = String(req.body?.etape ?? '');
  if (!(CLIENT_STEPS as readonly string[]).includes(etape)) { res.status(400).json({ error: 'Étape inconnue' }); return; }
  try { await countFunnel(etape as typeof CLIENT_STEPS[number]); } catch (err) { console.error('[FUNNEL]', err); }
  res.status(204).end();
});

router.get('/funnel', authenticate, authorize('admin'), async (req: Request, res: Response): Promise<void> => {
  try {
    res.json(await funnelReport(Number(req.query.jours) || 30));
  } catch (err) { res.status(500).json({ error: 'Erreur serveur' }); }
});

// Get services list (public)
router.get('/services', async (_req: Request, res: Response): Promise<void> => {
  try {
    const rows = await prisma.service.findMany({
      where: { actif: true }, // a closed service takes no bookings
      select: { id: true, nom: true },
      orderBy: { nom: 'asc' },
    });
    res.json(rows);
  } catch (err) { res.status(500).json({ error: 'Erreur serveur' }); }
});

// Get medecins list (public)
router.get('/medecins', async (_req: Request, res: Response): Promise<void> => {
  try {
    // P0-6 Phase 2: medecins live in the users table now.
    const rows = await prisma.user.findMany({
      where: { role: 'medecin', suspended: false },
      select: { id: true, nom: true, prenom: true, specialite: true },
      orderBy: { nom: 'asc' },
    });
    res.json(rows);
  } catch (err) { res.status(500).json({ error: 'Erreur serveur' }); }
});

// Book appointment
router.post('/rdv', portalAuth, validate(bookRendezVousPortalSchema), async (req: Request, res: Response): Promise<void> => {
  try {
    const { service_id, medecin_id, date_rdv, motif } = req.body;
    if (!date_rdv) { res.status(400).json({ error: 'Date requise' }); return; }
    const when = new Date(date_rdv);
    if (Number.isNaN(when.getTime()) || when.getTime() < Date.now()) {
      res.status(400).json({ error: 'Choisissez un créneau à venir' });
      return;
    }
    // Same rules as booking at the desk: within the doctor's hours, and not
    // on a slot already taken. Before, the portal booked any time, any slot.
    if (medecin_id) {
      const dispo = await checkMedecinAvailability(Number(medecin_id), when);
      if (!dispo.available) {
        res.status(400).json({ error: `Médecin indisponible à ce créneau. ${dispo.reason ?? ''}`.trim(), code: 'MEDECIN_INDISPONIBLE' });
        return;
      }
      if (await findRdvConflict(Number(medecin_id), when)) {
        res.status(409).json({ error: 'Ce créneau vient d\'être pris, choisissez-en un autre', code: 'CRENEAU_PRIS' });
        return;
      }
    }

    const n = (v: unknown) => (v === '' || v === undefined) ? null : v;
    const created = await prisma.rendezVous.create({
      data: {
        patientId: (req as any).patientId,
        medecinId: n(medecin_id) as number | null,
        serviceId: n(service_id) as number | null,
        dateRdv: when,
        motif: n(motif) as string | null,
      },
    });
    countFunnel('confirme').catch(err => console.error('[FUNNEL]', err));
    res.status(201).json(created);
  } catch (err) {
    if (isSlotTakenError(err)) { res.status(409).json({ error: 'Ce créneau vient d\'être pris, choisissez-en un autre', code: 'CRENEAU_PRIS' }); return; }
    console.error(err); res.status(500).json({ error: 'Erreur serveur' });
  }
});

export default router;
