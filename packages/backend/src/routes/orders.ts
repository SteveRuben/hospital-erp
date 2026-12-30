import { Router, Response } from 'express';
import { Prisma, OrderStatut } from '@prisma/client';
import { prisma } from '../config/db.js';
import { authenticate, authorize, AuthRequest } from '../middleware/auth.js';
import { generateReference } from '../services/reference.js';
import { validate, createOrderSchema } from '../middleware/validation.js';
import { patientAccessScope, canAccessPatient } from '../services/access-control.js';
import { scopeRelationWhere } from '../services/patient-scope.js';
import { assertTransition, WorkflowError } from '../services/workflow.js';

const router = Router();

const VALID_ORDER_STATUTS: ReadonlySet<OrderStatut> = new Set(
  Object.values(OrderStatut) as OrderStatut[],
);
function isValidOrderStatut(v: unknown): v is OrderStatut {
  return typeof v === 'string' && VALID_ORDER_STATUTS.has(v as OrderStatut);
}

// Get orders for a patient
router.get('/patient/:patientId', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const patientId = Number(req.params.patientId);
    if (!(await canAccessPatient(req.user!, patientId))) {
      res.status(403).json({ error: 'Accès refusé — ce patient ne vous est pas attribué' });
      return;
    }
    const { type_order, statut } = req.query;
    const where: Prisma.OrderWhereInput = { patientId };
    if (type_order) where.typeOrder = String(type_order);
    if (statut && isValidOrderStatut(String(statut))) where.statut = String(statut) as OrderStatut;
    const rows = await prisma.order.findMany({
      where,
      include: {
        concept: { select: { nom: true, code: true } },
        orderer: { select: { nom: true, prenom: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    const mapped = rows.map(o => ({
      ...o,
      // The page reads snake_case; the Type column was always blank.
      type_order: o.typeOrder,
      concept_nom: o.concept?.nom ?? null,
      concept_code: o.concept?.code ?? null,
      orderer_nom: o.orderer?.nom ?? null,
      orderer_prenom: o.orderer?.prenom ?? null,
    }));
    res.json(mapped);
  } catch (err) { res.status(500).json({ error: 'Erreur serveur' }); }
});

// Get all active orders (for lab, pharmacy, etc.)
router.get('/', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { type_order, statut = 'actif', page = '1', limit = '20' } = req.query;
    // 'tous' = every status (the "All statuses" filter); otherwise default to active.
    const where: Prisma.OrderWhereInput = {};
    if (String(statut) !== 'tous') {
      where.statut = isValidOrderStatut(String(statut)) ? (String(statut) as OrderStatut) : OrderStatut.actif;
    }
    if (type_order) where.typeOrder = String(type_order);
    Object.assign(where, scopeRelationWhere(await patientAccessScope(req.user!)));

    const pg = Math.max(1, Number(page));
    const lim = Math.min(100, Math.max(1, Number(limit)));

    const [total, rows] = await Promise.all([
      prisma.order.count({ where }),
      prisma.order.findMany({
        where,
        include: {
          concept: { select: { nom: true, code: true } },
          orderer: { select: { nom: true, prenom: true } },
          patient: { select: { nom: true, prenom: true } },
        },
        orderBy: [{ urgence: 'desc' }, { createdAt: 'desc' }],
        take: lim,
        skip: (pg - 1) * lim,
      }),
    ]);

    const mapped = rows.map(o => ({
      ...o,
      // The page reads snake_case; the Type column was always blank.
      type_order: o.typeOrder,
      concept_nom: o.concept?.nom ?? null,
      concept_code: o.concept?.code ?? null,
      orderer_nom: o.orderer?.nom ?? null,
      orderer_prenom: o.orderer?.prenom ?? null,
      patient_nom: o.patient?.nom ?? null,
      patient_prenom: o.patient?.prenom ?? null,
    }));

    res.json({ data: mapped, total, page: pg, limit: lim, totalPages: Math.ceil(total / lim) });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Erreur serveur' }); }
});

// Recharge un order avec ses jointures (concept, prescripteur) et le mappe en
// snake_case — réutilisé par POST/PUT pour renvoyer la même forme que le GET,
// au lieu de forcer concept_nom/orderer_nom à null (qui affichait « — » en
// attendant le prochain refresh).
async function fetchOrderDTO(id: number) {
  const o = await prisma.order.findUnique({
    where: { id },
    include: {
      concept: { select: { nom: true, code: true } },
      orderer: { select: { nom: true, prenom: true } },
    },
  });
  if (!o) return null;
  return {
    ...o,
    concept_nom: o.concept?.nom ?? null,
    concept_code: o.concept?.code ?? null,
    orderer_nom: o.orderer?.nom ?? null,
    orderer_prenom: o.orderer?.prenom ?? null,
  };
}

// Create order
router.post('/', authenticate, authorize('admin', 'medecin'), validate(createOrderSchema), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { patient_id, encounter_id, concept_id, type_order, urgence, instructions, dosage, frequence, duree, voie, quantite } = req.body;
    if (!patient_id || !type_order) { res.status(400).json({ error: 'Patient et type requis' }); return; }
    const n = (v: unknown) => (v === '' || v === undefined) ? null : v;
    const reference = await generateReference('orders');
    const created = await prisma.order.create({
      data: {
        reference,
        patientId: Number(patient_id),
        encounterId: n(encounter_id) as number | null,
        conceptId: n(concept_id) as number | null,
        typeOrder: String(type_order),
        ordererId: req.user!.id,
        urgence: (n(urgence) as string | null) || 'routine',
        instructions: n(instructions) as string | null,
        dosage: n(dosage) as string | null,
        frequence: n(frequence) as string | null,
        duree: n(duree) as string | null,
        voie: n(voie) as string | null,
        quantite: n(quantite) as number | null,
      },
    });
    res.status(201).json(await fetchOrderDTO(created.id));
  } catch (err) { console.error(err); res.status(500).json({ error: 'Erreur serveur' }); }
});

// Update order status
router.put('/:id/statut', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { statut, resultat } = req.body;
    if (!isValidOrderStatut(statut)) { res.status(400).json({ error: 'Statut invalide' }); return; }
    const id = Number(req.params.id);
    const before = await prisma.order.findUnique({ where: { id }, select: { statut: true } });
    if (!before) { res.status(404).json({ error: 'Non trouvé' }); return; }
    try { assertTransition('order', before.statut, statut); }
    catch (e) {
      if (e instanceof WorkflowError) { res.status(400).json({ error: e.message }); return; }
      throw e;
    }
    const data: Parameters<typeof prisma.order.update>[0]['data'] = { statut };
    if (resultat) {
      data.resultat = resultat;
      data.dateResultat = new Date();
    }
    try {
      await prisma.order.update({ where: { id }, data });
      res.json(await fetchOrderDTO(id));
    } catch {
      res.status(404).json({ error: 'Non trouvé' });
    }
  } catch (err) { res.status(500).json({ error: 'Erreur serveur' }); }
});

export default router;
