import { Router, Response } from 'express';
import { prisma } from '../config/db.js';
import { authenticate, authorize, AuthRequest } from '../middleware/auth.js';
import { validate, createPavillonSchema, createLitSchema } from '../middleware/validation.js';
import { Prisma, LitStatut, HospitalisationStatut } from '@prisma/client';
import { notifyMany } from '../services/notify.js';
import { assertTransition, WorkflowError } from '../services/workflow.js';
import { billHospitalisation } from '../services/billing.js';

const router = Router();

const VALID_LIT_STATUTS: ReadonlySet<LitStatut> = new Set(
  Object.values(LitStatut) as LitStatut[],
);
function isValidLitStatut(v: unknown): v is LitStatut {
  return typeof v === 'string' && VALID_LIT_STATUTS.has(v as LitStatut);
}

// === PAVILLONS ===
router.get('/pavillons', authenticate, async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT p.*,
             s.nom as service_nom,
             (SELECT COUNT(*) FROM lits l WHERE l.pavillon_id = p.id)::bigint as nb_lits,
             (SELECT COUNT(*) FROM lits l WHERE l.pavillon_id = p.id AND l.statut = 'disponible')::bigint as lits_disponibles
      FROM pavillons p
      LEFT JOIN services s ON p.service_id = s.id
      ORDER BY p.nom
    `;
    res.json(rows.map(r => ({
      ...r,
      nb_lits: Number(r.nb_lits as bigint),
      lits_disponibles: Number(r.lits_disponibles as bigint),
    })));
  } catch (err) { console.error(err); res.status(500).json({ error: 'Erreur serveur' }); }
});

router.post('/pavillons', authenticate, authorize('admin'), validate(createPavillonSchema), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { nom, etage, service_id, capacite, description } = req.body;
    const n = (v: unknown) => (v === '' || v === undefined) ? null : v;
    const created = await prisma.pavillon.create({
      data: {
        nom,
        etage: n(etage) as string | null,
        serviceId: n(service_id) as number | null,
        capacite: capacite || 0,
        description: n(description) as string | null,
      },
    });
    res.status(201).json(created);
  } catch (err) { res.status(500).json({ error: 'Erreur serveur' }); }
});

// === LITS ===
router.get('/', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { pavillon_id, statut } = req.query;
    const filters: Prisma.Sql[] = [];
    if (pavillon_id) filters.push(Prisma.sql`l.pavillon_id = ${Number(pavillon_id)}`);
    if (statut) filters.push(Prisma.sql`l.statut = ${String(statut)}`);
    const whereClause = filters.length ? Prisma.sql`WHERE ${Prisma.join(filters, ' AND ')}` : Prisma.empty;
    const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT l.*, p.nom as pavillon_nom, p.etage
      FROM lits l
      LEFT JOIN pavillons p ON l.pavillon_id = p.id
      ${whereClause}
      ORDER BY p.nom, l.numero
    `;
    res.json(rows);
  } catch (err) { res.status(500).json({ error: 'Erreur serveur' }); }
});

router.post('/', authenticate, authorize('admin'), validate(createLitSchema), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { pavillon_id, numero, type_lit } = req.body;
    const n = (v: unknown) => (v === '' || v === undefined) ? null : v;
    const created = await prisma.lit.create({
      data: {
        pavillonId: pavillon_id ? Number(pavillon_id) : null,
        numero,
        typeLit: (n(type_lit) as string | null) || 'standard',
      },
    });
    res.status(201).json(created);
  } catch (err) { res.status(500).json({ error: 'Erreur serveur' }); }
});

router.put('/:id/statut', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { statut } = req.body;
    if (!isValidLitStatut(statut)) { res.status(400).json({ error: 'Statut invalide' }); return; }
    const id = Number(req.params.id);
    const before = await prisma.lit.findUnique({ where: { id }, select: { statut: true } });
    if (!before) { res.status(404).json({ error: 'Lit non trouvé' }); return; }
    try { assertTransition('lit', before.statut, statut); }
    catch (e) {
      if (e instanceof WorkflowError) { res.status(400).json({ error: e.message }); return; }
      throw e;
    }
    const updated = await prisma.lit.update({ where: { id }, data: { statut } });
    res.json(updated);
  } catch (err) { res.status(500).json({ error: 'Erreur serveur' }); }
});

// === HOSPITALISATIONS ===
router.get('/hospitalisations', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { statut = 'active' } = req.query;
    const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT h.*,
             p.nom as patient_nom, p.prenom as patient_prenom,
             l.numero as lit_numero,
             pav.nom as pavillon_nom,
             m.nom as medecin_nom, m.prenom as medecin_prenom,
             s.nom as service_nom
      FROM hospitalisations h
      LEFT JOIN patients p ON h.patient_id = p.id
      LEFT JOIN lits l ON h.lit_id = l.id
      LEFT JOIN pavillons pav ON l.pavillon_id = pav.id
      LEFT JOIN users m ON h.medecin_id = m.id AND m.role = 'medecin'
      LEFT JOIN services s ON h.service_id = s.id
      WHERE h.statut = ${String(statut)}::"HospitalisationStatut"
      ORDER BY h.date_admission DESC
    `;
    res.json(rows);
  } catch (err) { res.status(500).json({ error: 'Erreur serveur' }); }
});

router.post('/hospitalisations', authenticate, authorize('admin', 'medecin'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { patient_id, lit_id, medecin_id, service_id, motif, notes } = req.body;
    const n = (v: unknown) => (v === '' || v === undefined) ? null : v;
    if (!Number.isInteger(Number(patient_id)) || Number(patient_id) <= 0) {
      res.status(400).json({ error: 'Patient requis' });
      return;
    }
    // Before, a bed already taken was handed to a second patient (and freed
    // when the first left), and a patient in hospital could be admitted again.
    class Refus extends Error { constructor(public code: string, msg: string) { super(msg); } }
    let created;
    try {
      created = await prisma.$transaction(async (tx) => {
        // Lock the patient's row so two admissions of the same patient cannot both pass.
        await tx.$queryRaw`SELECT id FROM patients WHERE id = ${Number(patient_id)} FOR UPDATE`;
        const deja = await tx.hospitalisation.findFirst({ where: { patientId: Number(patient_id), statut: HospitalisationStatut.active }, select: { id: true } });
        if (deja) throw new Refus('DEJA_HOSPITALISE', 'Ce patient est déjà hospitalisé');
        if (lit_id) {
          // Takes the bed only if it is free: a concurrent admission gets 0 rows.
          const pris = await tx.lit.updateMany({ where: { id: Number(lit_id), statut: LitStatut.disponible }, data: { statut: LitStatut.occupe } });
          if (pris.count === 0) throw new Refus('LIT_INDISPONIBLE', "Ce lit n'est pas disponible");
        }
        return tx.hospitalisation.create({
          data: {
            patientId: Number(patient_id),
            litId: n(lit_id) as number | null,
            medecinId: n(medecin_id) as number | null,
            serviceId: n(service_id) as number | null,
            motif: n(motif) as string | null,
            notes: n(notes) as string | null,
          },
        });
      });
    } catch (e) {
      if (e instanceof Refus) { res.status(409).json({ error: e.message, code: e.code }); return; }
      throw e;
    }

    // Notify admins + the assigned medecin (via name match — same pattern as
    // access-control.canAccessPatient). Best-effort, must not block admission.
    try {
      const [admins, patient, service, medecinUserId] = await Promise.all([
        prisma.user.findMany({ where: { role: 'admin' }, select: { id: true } }),
        prisma.patient.findUnique({ where: { id: Number(patient_id) }, select: { nom: true, prenom: true } }),
        service_id ? prisma.service.findUnique({ where: { id: Number(service_id) }, select: { nom: true } }) : Promise.resolve(null),
        // P0-6 Phase 2: medecin_id now IS the user id (no more
        // Medecin table). Verify the user exists and has role='medecin'
        // before treating it as a notification recipient.
        medecin_id
          ? prisma.user.findFirst({ where: { id: Number(medecin_id), role: 'medecin' }, select: { id: true } }).then(u => u?.id ?? null)
          : Promise.resolve(null),
      ]);
      const recipients = [
        ...admins.map(a => a.id),
        ...(medecinUserId ? [medecinUserId] : []),
      ].filter(id => id !== req.user!.id);

      const patientLabel = patient ? `${patient.prenom} ${patient.nom}` : `patient #${patient_id}`;
      const serviceLabel = service ? ` (${service.nom})` : '';
      await notifyMany(recipients, {
        type: 'admission',
        title: `Admission : ${patientLabel}${serviceLabel}`,
        body: motif ? String(motif).substring(0, 200) : 'Admission enregistrée',
        link: `/app/patients/${patient_id}`,
      });
    } catch (err) {
      console.error('[LITS] admission notification fanout failed:', err);
    }

    res.status(201).json(created);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Erreur serveur' }); }
});

router.put('/hospitalisations/:id/sortie', authenticate, authorize('admin', 'medecin'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const id = Number(req.params.id);
    const hosp = await prisma.hospitalisation.findUnique({ where: { id }, select: { id: true, litId: true, statut: true, patientId: true, serviceId: true, dateAdmission: true } });
    if (!hosp) { res.status(404).json({ error: 'Non trouvé' }); return; }
    // A repeat discharge used to pass (same-status transitions are allowed)
    // and overwrite the discharge date.
    if (hosp.statut !== HospitalisationStatut.active) {
      res.status(409).json({ error: 'Cette hospitalisation est déjà clôturée', code: 'DEJA_SORTI' });
      return;
    }
    try { assertTransition('hospitalisation', hosp.statut, HospitalisationStatut.sortie); }
    catch (e) {
      if (e instanceof WorkflowError) { res.status(400).json({ error: e.message }); return; }
      throw e;
    }
    const updated = await prisma.$transaction(async (tx) => {
      // Only the request that actually closes the stay goes on (concurrent double click).
      const closed = await tx.hospitalisation.updateMany({ where: { id, statut: HospitalisationStatut.active }, data: { statut: HospitalisationStatut.sortie, dateSortie: new Date() } });
      if (closed.count === 0) return null;
      if (hosp.litId) {
        // occupe → disponible is the canonical discharge transition.
        // If the bed had been re-flagged (maintenance/reserve) in the
        // meantime we still release it because the patient is gone.
        await tx.lit.update({ where: { id: hosp.litId }, data: { statut: LitStatut.disponible } });
      }
      return tx.hospitalisation.findUnique({ where: { id } });
    });
    if (!updated) { res.status(409).json({ error: 'Cette hospitalisation est déjà clôturée', code: 'DEJA_SORTI' }); return; }

    const nbNuits = Math.max(1, Math.ceil((Date.now() - new Date(hosp.dateAdmission).getTime()) / 86400000));
    let servicePrix = 0;
    if (hosp.serviceId) {
      const svc = await prisma.service.findUnique({ where: { id: hosp.serviceId }, select: { prix: true } });
      servicePrix = Number(svc?.prix ?? 0);
    }
    billHospitalisation({
      patientId: hosp.patientId,
      serviceId: hosp.serviceId,
      montant: servicePrix * nbNuits,
      sourceId: hosp.id,
      userId: req.user!.id,
      nbNuits,
    }).catch(err => console.error('[BILLING] Hospitalisation billing failed:', err));

    res.json(updated);
  } catch (err) { res.status(500).json({ error: 'Erreur serveur' }); }
});

// Stats
router.get('/stats', authenticate, async (_req: AuthRequest, res: Response): Promise<void> => {
  try {
    const [totalLits, disponibles, occupes, hospActives] = await Promise.all([
      prisma.lit.count(),
      prisma.lit.count({ where: { statut: LitStatut.disponible } }),
      prisma.lit.count({ where: { statut: LitStatut.occupe } }),
      prisma.hospitalisation.count({ where: { statut: HospitalisationStatut.active } }),
    ]);
    res.json({ totalLits, disponibles, occupes, hospitalisations: hospActives });
  } catch (err) { res.status(500).json({ error: 'Erreur serveur' }); }
});

export default router;
