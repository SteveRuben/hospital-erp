import { Router, Response } from 'express';
import { prisma } from '../config/db.js';
import { authenticate, authorize, AuthRequest } from '../middleware/auth.js';
import { validate, createTarifSchema, createFactureSchema, createPaiementSchema } from '../middleware/validation.js';
import { Prisma, FactureStatut } from '@prisma/client';
import { canTransition } from '../services/workflow.js';
import { billPaiement } from '../services/billing.js';
import { FINANCE_READ } from '../config/rbac.js';
import { hospitalToday, localDay } from '../config/timezone.js';

const router = Router();

// === TARIFS ===
router.get('/tarifs', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { categorie, service_id } = req.query;
    const filters: Prisma.Sql[] = [Prisma.sql`t.actif = TRUE`];
    if (categorie) filters.push(Prisma.sql`t.categorie = ${String(categorie)}`);
    if (service_id) filters.push(Prisma.sql`t.service_id = ${Number(service_id)}`);
    const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT t.*, s.nom as service_nom
      FROM tarifs t
      LEFT JOIN services s ON t.service_id = s.id
      WHERE ${Prisma.join(filters, ' AND ')}
      ORDER BY t.categorie, t.libelle
    `;
    res.json(rows);
  } catch (err) { res.status(500).json({ error: 'Erreur serveur' }); }
});

router.post('/tarifs', authenticate, authorize('admin', 'comptable'), validate(createTarifSchema), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { code, libelle, categorie, montant, service_id } = req.body;
    const n = (v: unknown) => (v === '' || v === undefined) ? null : v;
    const created = await prisma.tarif.create({
      data: {
        code,
        libelle,
        categorie,
        montant,
        serviceId: n(service_id) as number | null,
      },
    });
    res.status(201).json(created);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Erreur serveur' }); }
});

router.put('/tarifs/:id', authenticate, authorize('admin', 'comptable'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const id = Number(req.params.id);
    const { code, libelle, categorie, montant, service_id, actif } = req.body;
    const n = (v: unknown) => (v === '' || v === undefined) ? null : v;
    try {
      const updated = await prisma.tarif.update({
        where: { id },
        data: {
          code,
          libelle,
          categorie,
          montant,
          serviceId: n(service_id) as number | null,
          actif: actif !== false,
        },
      });
      res.json(updated);
    } catch {
      res.status(404).json({ error: 'Non trouvé' });
    }
  } catch (err) { res.status(500).json({ error: 'Erreur serveur' }); }
});

// Remove a tarif from the catalogue. Existing invoices that referenced it
// kept the libelle + prix_unitaire snapshot at create time, so deleting here
// doesn't retroactively erase history — only the catalogue entry goes away.
router.delete('/tarifs/:id', authenticate, authorize('admin', 'comptable'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const id = Number(req.params.id);
    try {
      await prisma.tarif.delete({ where: { id } });
      res.json({ ok: true });
    } catch {
      res.status(404).json({ error: 'Non trouvé' });
    }
  } catch (err) { res.status(500).json({ error: 'Erreur serveur' }); }
});

// === CAISSE — ALL PENDING PAYMENTS ===
router.get('/caisse', authenticate, authorize(...FINANCE_READ), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const examens = await prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT examens.id, 'examen' as entity_type, examens.type_examen as label,
             examens.montant, examens.patient_id,
             patients.nom as patient_nom, patients.prenom as patient_prenom, patients.telephone as patient_telephone,
             examens.date_examen as date,
             examens.statut as entity_statut
      FROM examens
      JOIN patients ON examens.patient_id = patients.id
      WHERE examens.paye = false
        AND (examens.statut = 'a_payer' OR (examens.statut = 'demande' AND examens.montant IS NOT NULL AND examens.montant > 0))
    `;

    const dispensations = await prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT dispensations.id, 'dispensation' as entity_type, medicaments.nom as label,
             (medicaments.prix_unitaire * dispensations.quantite_delivree) as montant,
             dispensations.patient_id,
             patients.nom as patient_nom, patients.prenom as patient_prenom, patients.telephone as patient_telephone,
             dispensations.date_dispensation as date,
             'a_payer' as entity_statut
      FROM dispensations
      JOIN medicaments ON dispensations.medicament_id = medicaments.id
      JOIN patients ON dispensations.patient_id = patients.id
      WHERE dispensations.patient_id IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM recettes WHERE recettes.source_kind = 'dispensation' AND recettes.source_id = dispensations.id AND (recettes.annulee = false OR recettes.annulee IS NULL))
    `;

    const hospitalisations = await prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT hospitalisations.id, 'hospitalisation' as entity_type,
             services.nom || ' — ' || hospitalisations.motif as label,
             (services.prix * GREATEST(1, EXTRACT(DAY FROM (COALESCE(hospitalisations.date_sortie, NOW()) - hospitalisations.date_admission)))) as montant,
             hospitalisations.patient_id,
             patients.nom as patient_nom, patients.prenom as patient_prenom, patients.telephone as patient_telephone,
             hospitalisations.date_admission as date,
             hospitalisations.statut as entity_statut
      FROM hospitalisations
      JOIN patients ON hospitalisations.patient_id = patients.id
      LEFT JOIN services ON hospitalisations.service_id = services.id
      WHERE hospitalisations.statut = 'active'
        AND services.prix IS NOT NULL AND services.prix > 0
        AND NOT EXISTS (SELECT 1 FROM recettes WHERE recettes.source_kind = 'hospitalisation' AND recettes.source_id = hospitalisations.id AND (recettes.annulee = false OR recettes.annulee IS NULL))
    `;

    const all = [...examens, ...dispensations, ...hospitalisations].sort((a, b) => {
      const da = new Date(a.date as string).getTime();
      const db = new Date(b.date as string).getTime();
      return db - da;
    });

    res.json(all);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Erreur serveur' }); }
});

// === FACTURES ===
router.get('/factures', authenticate, authorize(...FINANCE_READ), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { patient_id, statut } = req.query;
    const filters: Prisma.Sql[] = [Prisma.sql`1=1`];
    if (patient_id) filters.push(Prisma.sql`f.patient_id = ${Number(patient_id)}`);
    if (statut) filters.push(Prisma.sql`f.statut = ${String(statut)}`);
    const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT f.*,
             p.nom as patient_nom, p.prenom as patient_prenom
      FROM factures f
      LEFT JOIN patients p ON f.patient_id = p.id
      WHERE ${Prisma.join(filters, ' AND ')}
      ORDER BY f.date_facture DESC
    `;
    res.json(rows);
  } catch (err) { res.status(500).json({ error: 'Erreur serveur' }); }
});

router.get('/factures/:id', authenticate, authorize(...FINANCE_READ), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const id = Number(req.params.id);
    const factureRows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT f.*,
             p.nom as patient_nom, p.prenom as patient_prenom, p.telephone as patient_telephone
      FROM factures f
      LEFT JOIN patients p ON f.patient_id = p.id
      WHERE f.id = ${id}
    `;
    if (factureRows.length === 0) { res.status(404).json({ error: 'Non trouvée' }); return; }
    const lignes = await prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT fl.*, t.code as tarif_code
      FROM facture_lignes fl
      LEFT JOIN tarifs t ON fl.tarif_id = t.id
      WHERE fl.facture_id = ${id}
    `;
    const paiements = await prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT pa.*, u.nom as recu_nom, u.prenom as recu_prenom
      FROM paiements pa
      LEFT JOIN users u ON pa.recu_par = u.id
      WHERE pa.facture_id = ${id}
      ORDER BY pa.date_paiement DESC
    `;
    res.json({ ...factureRows[0], lignes, paiements });
  } catch (err) { res.status(500).json({ error: 'Erreur serveur' }); }
});

router.post('/factures', authenticate, authorize('admin', 'comptable'), validate(createFactureSchema), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { patient_id, lignes, notes } = req.body;
    // Generate invoice number
    const [countRow] = await prisma.$queryRaw<Array<{ c: bigint }>>`
      SELECT COUNT(*)::bigint as c FROM factures WHERE ${localDay(Prisma.sql`created_at`)} = ${hospitalToday()}::date
    `;
    const c = Number(countRow.c);
    const num = `FAC-${hospitalToday().replace(/-/g, '')}-${String(c + 1).padStart(4, '0')}`;
    const typedLignes = lignes as Array<{ tarif_id?: number; libelle: string; quantite?: number; prix_unitaire: number }>;
    const montant_total = typedLignes.reduce((s, l) => s + l.prix_unitaire * (l.quantite || 1), 0);

    const created = await prisma.$transaction(async (tx) => {
      const facture = await tx.facture.create({
        data: {
          numero: num,
          patientId: patient_id ?? null,
          montantTotal: montant_total,
          notes: notes || null,
          createdBy: req.user!.id,
        },
      });
      for (const l of typedLignes) {
        const montant = l.prix_unitaire * (l.quantite || 1);
        await tx.factureLigne.create({
          data: {
            factureId: facture.id,
            tarifId: l.tarif_id || null,
            libelle: l.libelle,
            quantite: l.quantite || 1,
            prixUnitaire: l.prix_unitaire,
            montant,
          },
        });
      }
      return facture;
    });

    res.status(201).json(created);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Erreur serveur' }); }
});

// === PAIEMENTS ===
router.post('/paiements', authenticate, authorize('admin', 'comptable'), validate(createPaiementSchema), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { facture_id, montant, mode_paiement, reference, notes } = req.body;
    const n = (v: unknown) => (v === '' || v === undefined) ? null : v;
    // Check the invoice before taking money: every payment is also copied
    // into the day's cash takings, so an overpayment or a payment on a
    // closed invoice would inflate the till.
    const target = await prisma.facture.findUnique({
      where: { id: Number(facture_id) },
      select: { statut: true, montantTotal: true, montantPaye: true },
    });
    if (!target) { res.status(404).json({ error: 'Facture non trouvée' }); return; }
    if (target.statut === FactureStatut.payee || target.statut === FactureStatut.annulee) {
      res.status(409).json({ error: target.statut === FactureStatut.payee ? 'Facture déjà soldée' : 'Facture annulée' });
      return;
    }
    const reste = Number(target.montantTotal) - Number(target.montantPaye ?? 0);
    if (Number(montant) > reste + 0.005) {
      res.status(400).json({ error: `Le montant dépasse le reste à payer (${reste})` });
      return;
    }
    const paiement = await prisma.paiement.create({
      data: {
        factureId: Number(facture_id),
        montant,
        modePaiement: (n(mode_paiement) as string | null) || 'especes',
        reference: n(reference) as string | null,
        recuPar: req.user!.id,
        notes: n(notes) as string | null,
      },
    });

    // Update facture
    const agg = await prisma.paiement.aggregate({
      where: { factureId: Number(facture_id) },
      _sum: { montant: true },
    });
    const facture = await prisma.facture.findUnique({ where: { id: Number(facture_id) }, select: { montantTotal: true, statut: true, patientId: true } });
    const paye = Number(agg._sum.montant ?? 0);
    const total = Number(facture?.montantTotal ?? 0);
    const nextStatut: FactureStatut = paye >= total ? FactureStatut.payee : FactureStatut.partielle;
    // Only advance the statut if the workflow allows it. A cancelled
    // facture (annulee) should not silently reopen because a stale
    // payment arrived. canTransition allows self-transitions, so
    // re-recording a payment on a 'partielle' invoice still works.
    const newStatut = facture && canTransition('facture', facture.statut, nextStatut) ? nextStatut : facture?.statut ?? nextStatut;
    await prisma.facture.update({
      where: { id: Number(facture_id) },
      data: { montantPaye: paye, statut: newStatut },
    });

    // Bridge: paiement → recette for financial reporting
    if (facture) {
      billPaiement({
        patientId: facture.patientId,
        montant: montant,
        sourceId: paiement.id,
        userId: req.user!.id,
        modePaiement: mode_paiement,
      }).catch(err => console.error('[BILLING] Paiement bridge failed:', err));
    }

    res.status(201).json(paiement);
  } catch (err) { console.error(err); res.status(500).json({ error: 'Erreur serveur' }); }
});

export default router;
