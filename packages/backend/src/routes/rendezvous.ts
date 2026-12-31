import { Router, Response } from 'express';
import { prisma } from '../config/db.js';
import { authenticate, authorize, AuthRequest } from '../middleware/auth.js';
import { validate, createRendezVousSchema } from '../middleware/validation.js';
import { Prisma, RendezVousStatut, Priorite } from '@prisma/client';
import { patientAccessScope, canAccessPatient } from '../services/access-control.js';
import { scopePatientSql } from '../services/patient-scope.js';
import { assertTransition, WorkflowError } from '../services/workflow.js';
import { checkMedecinAvailability, findRdvConflict, isSlotTakenError } from '../services/medecin-availability.js';
import { hospitalToday, localDay } from '../config/timezone.js';

const router = Router();

// Single source of truth for RDV statuts, derived from the Prisma enum
// so any new label is a one-place schema change.
const VALID_RDV_STATUTS: ReadonlySet<RendezVousStatut> = new Set(
  Object.values(RendezVousStatut) as RendezVousStatut[],
);
function isValidRdvStatut(v: unknown): v is RendezVousStatut {
  return typeof v === 'string' && VALID_RDV_STATUTS.has(v as RendezVousStatut);
}
const VALID_PRIORITES: ReadonlySet<Priorite> = new Set(Object.values(Priorite) as Priorite[]);
function isValidPriorite(v: unknown): v is Priorite {
  return typeof v === 'string' && VALID_PRIORITES.has(v as Priorite);
}

const baseSelect = Prisma.sql`
  SELECT r.*,
         p.nom as patient_nom, p.prenom as patient_prenom,
         m.nom as medecin_nom, m.prenom as medecin_prenom,
         s.nom as service_nom
  FROM rendez_vous r
  LEFT JOIN patients p ON r.patient_id = p.id
  LEFT JOIN users m ON r.medecin_id = m.id AND m.role = 'medecin'
  LEFT JOIN services s ON r.service_id = s.id
`;

// Get all rendez-vous (with optional filters)
router.get('/', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { date, medecin_id, service_id, statut } = req.query;
    const filters: Prisma.Sql[] = [];
    if (date) filters.push(Prisma.sql`${localDay(Prisma.sql`r.date_rdv`)} = ${String(date)}::date`);
    if (medecin_id) filters.push(Prisma.sql`r.medecin_id = ${Number(medecin_id)}`);
    if (service_id) filters.push(Prisma.sql`r.service_id = ${Number(service_id)}`);
    if (statut && isValidRdvStatut(String(statut))) {
      filters.push(Prisma.sql`r.statut = ${String(statut)}::"RendezVousStatut"`);
    }
    const patientFilter = scopePatientSql(await patientAccessScope(req.user!), Prisma.sql`r.patient_id`);
    const whereClause = Prisma.sql`WHERE TRUE ${filters.length ? Prisma.sql`AND ${Prisma.join(filters, ' AND ')}` : Prisma.empty} ${patientFilter}`;
    const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
      ${baseSelect}
      ${whereClause}
      ORDER BY r.priorite ASC, r.date_rdv ASC
    `;
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Get today's rendez-vous
router.get('/today', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const scope = await patientAccessScope(req.user!);
    const patientFilter = scopePatientSql(scope, Prisma.sql`r.patient_id`);
    const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
      ${baseSelect}
      WHERE ${localDay(Prisma.sql`r.date_rdv`)} = ${hospitalToday()}::date
      ${patientFilter}
      ORDER BY r.priorite ASC, r.date_rdv ASC
    `;
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Get single rendez-vous
router.get('/:id', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const id = Number(req.params.id);
    const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
      ${baseSelect}
      WHERE r.id = ${id}
    `;
    if (rows.length === 0) {
      res.status(404).json({ error: 'Rendez-vous non trouvé' });
      return;
    }
    const patientId = Number(rows[0].patient_id);
    if (!(await canAccessPatient(req.user!, patientId))) {
      res.status(403).json({ error: 'Accès refusé — ce patient ne vous est pas attribué' });
      return;
    }
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Create rendez-vous
router.post('/', authenticate, authorize('admin', 'medecin', 'reception'), validate(createRendezVousSchema), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { patient_id, medecin_id, service_id, date_rdv, motif, notes, priorite } = req.body;

    if (!patient_id || !medecin_id || !date_rdv) {
      res.status(400).json({ error: 'Patient, médecin et date requis' });
      return;
    }

    // Blocage strict : le RDV doit tomber dans les disponibilités du médecin.
    const dispo = await checkMedecinAvailability(Number(medecin_id), new Date(date_rdv));
    if (!dispo.available) {
      res.status(400).json({ error: `Médecin indisponible à ce créneau. ${dispo.reason ?? ''}`.trim(), code: 'MEDECIN_INDISPONIBLE' });
      return;
    }
    const conflit = await findRdvConflict(Number(medecin_id), new Date(date_rdv));
    if (conflit) {
      res.status(409).json({ error: 'Ce médecin a déjà un rendez-vous à ce créneau', code: 'CRENEAU_PRIS', conflit_id: conflit.id });
      return;
    }

    const created = await prisma.rendezVous.create({
      data: {
        patientId: Number(patient_id),
        medecinId: Number(medecin_id),
        serviceId: service_id ? Number(service_id) : null,
        dateRdv: new Date(date_rdv),
        motif: motif ?? null,
        notes: notes ?? null,
        priorite: isValidPriorite(priorite) ? priorite : Priorite.normal,
      },
    });

    res.status(201).json(created);
  } catch (err) {
    if (isSlotTakenError(err)) { res.status(409).json({ error: 'Ce médecin a déjà un rendez-vous à ce créneau', code: 'CRENEAU_PRIS' }); return; }
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Update rendez-vous
router.put('/:id', authenticate, authorize('admin', 'medecin', 'reception'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const id = Number(req.params.id);
    const { patient_id, medecin_id, service_id, date_rdv, motif, notes, statut, priorite } = req.body;

    // Reprogrammation : revérifier la disponibilité si médecin + date fournis.
    if (medecin_id && date_rdv) {
      const dispo = await checkMedecinAvailability(Number(medecin_id), new Date(date_rdv));
      if (!dispo.available) {
        res.status(400).json({ error: `Médecin indisponible à ce créneau. ${dispo.reason ?? ''}`.trim(), code: 'MEDECIN_INDISPONIBLE' });
        return;
      }
      const conflit = await findRdvConflict(Number(medecin_id), new Date(date_rdv), id);
      if (conflit) {
        res.status(409).json({ error: 'Ce médecin a déjà un rendez-vous à ce créneau', code: 'CRENEAU_PRIS', conflit_id: conflit.id });
        return;
      }
    }

    const data: Prisma.RendezVousUpdateInput = {
      patient: { connect: { id: Number(patient_id) } },
      medecin: medecin_id ? { connect: { id: Number(medecin_id) } } : { disconnect: true },
      service: service_id ? { connect: { id: Number(service_id) } } : { disconnect: true },
      dateRdv: new Date(date_rdv),
      motif: motif ?? null,
      notes: notes ?? null,
    };
    if (priorite !== undefined && isValidPriorite(priorite)) data.priorite = priorite;
    if (statut !== undefined && statut !== null) {
      if (!isValidRdvStatut(statut)) {
        res.status(400).json({ error: 'Statut invalide' });
        return;
      }
      const before = await prisma.rendezVous.findUnique({ where: { id }, select: { statut: true } });
      if (!before) { res.status(404).json({ error: 'Rendez-vous non trouvé' }); return; }
      try { assertTransition('rdv', before.statut, statut); }
      catch (e) {
        if (e instanceof WorkflowError) { res.status(400).json({ error: e.message }); return; }
        throw e;
      }
      data.statut = statut;
    }

    try {
      const updated = await prisma.rendezVous.update({ where: { id }, data });
      res.json(updated);
    } catch {
      res.status(404).json({ error: 'Rendez-vous non trouvé' });
    }
  } catch (err) {
    if (isSlotTakenError(err)) { res.status(409).json({ error: 'Ce médecin a déjà un rendez-vous à ce créneau', code: 'CRENEAU_PRIS' }); return; }
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Update statut only
router.put('/:id/statut', authenticate, authorize('admin', 'medecin', 'reception'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { statut } = req.body;

    if (!statut) {
      res.status(400).json({ error: 'Statut requis' });
      return;
    }

    if (!isValidRdvStatut(statut)) {
      res.status(400).json({ error: 'Statut invalide' });
      return;
    }

    const id = Number(req.params.id);
    const before = await prisma.rendezVous.findUnique({ where: { id }, select: { statut: true } });
    if (!before) { res.status(404).json({ error: 'Rendez-vous non trouvé' }); return; }
    try { assertTransition('rdv', before.statut, statut); }
    catch (e) {
      if (e instanceof WorkflowError) { res.status(400).json({ error: e.message }); return; }
      throw e;
    }

    try {
      const updated = await prisma.rendezVous.update({ where: { id }, data: { statut } });
      res.json(updated);
    } catch {
      res.status(404).json({ error: 'Rendez-vous non trouvé' });
    }
  } catch (err) {
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Delete rendez-vous
router.delete('/:id', authenticate, authorize('admin', 'reception'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    try {
      await prisma.rendezVous.delete({ where: { id: Number(req.params.id) } });
      res.json({ message: 'Rendez-vous supprimé' });
    } catch {
      res.status(404).json({ error: 'Rendez-vous non trouvé' });
    }
  } catch (err) {
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

export default router;
