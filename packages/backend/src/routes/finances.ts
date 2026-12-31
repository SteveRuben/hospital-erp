import { Router, Response } from 'express';
import { prisma } from '../config/db.js';
import { authenticate, authorize, AuthRequest } from '../middleware/auth.js';
import { validate, createRecetteSchema, createDepenseSchema, createSortieFondsSchema, createClotureCaisseSchema } from '../middleware/validation.js';
import { auditCreate, auditDelete } from '../services/audit.js';
import { facilityScope } from '../services/facility-scope.js';
import { Prisma } from '@prisma/client';
import { FINANCE_READ } from '../config/rbac.js';
import { hospitalToday, hospitalDate, lastDayOfMonth } from '../config/timezone.js';

const router = Router();

// Recettes
router.get('/recettes', authenticate, authorize(...FINANCE_READ), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { date_debut, date_fin, service_id, patient_id, inclure_annulees } = req.query;
    const scope = facilityScope(req.user!, req.headers['x-facility-id']);
    const filters: Prisma.Sql[] = [Prisma.sql`1=1`];
    if (scope.kind === 'restricted') filters.push(Prisma.sql`r.facility_id = ${scope.facilityId}`);
    if (!inclure_annulees) filters.push(Prisma.sql`(r.annulee = FALSE OR r.annulee IS NULL)`);
    if (date_debut) filters.push(Prisma.sql`r.date_recette >= ${String(date_debut)}::date`);
    if (date_fin) filters.push(Prisma.sql`r.date_recette <= ${String(date_fin)}::date`);
    if (service_id) filters.push(Prisma.sql`r.service_id = ${Number(service_id)}`);
    if (patient_id) filters.push(Prisma.sql`r.patient_id = ${Number(patient_id)}`);
    const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT r.*,
             p.nom as patient_nom, p.prenom as patient_prenom,
             s.nom as service_nom
      FROM recettes r
      LEFT JOIN patients p ON r.patient_id = p.id
      LEFT JOIN services s ON r.service_id = s.id
      WHERE ${Prisma.join(filters, ' AND ')}
      ORDER BY r.date_recette DESC, r.id DESC
    `;
    res.json(rows);
  } catch (err) { res.status(500).json({ error: 'Erreur serveur' }); }
});

router.post('/recettes', authenticate, authorize('admin', 'comptable'), validate(createRecetteSchema), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { patient_id, service_id, type_acte, montant, mode_paiement, description } = req.body;
    const scope = facilityScope(req.user!, req.headers['x-facility-id']);
    const created = await prisma.recette.create({
      data: {
        patientId: patient_id ?? null,
        serviceId: service_id ?? null,
        typeActe: type_acte,
        montant,
        modePaiement: mode_paiement ?? null,
        description: description ?? null,
        dateRecette: hospitalDate(),
        ...(scope.kind === 'restricted' ? { facilityId: scope.facilityId } : {}),
      },
    });
    auditCreate(req.user!.id, 'recettes', created.id, `Recette ${type_acte}: ${montant} XAF`);
    res.status(201).json(created);
  } catch (err) { res.status(500).json({ error: 'Erreur serveur' }); }
});

router.delete('/recettes/:id', authenticate, authorize('admin', 'comptable'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    // SECURITY: Soft-delete via annulation (comptabilité exige conservation des écritures)
    const id = Number(req.params.id);
    const existing = await prisma.recette.findUnique({ where: { id }, select: { id: true, annulee: true } });
    if (!existing) { res.status(404).json({ error: 'Recette non trouvée' }); return; }
    if (existing.annulee) { res.status(400).json({ error: 'Recette déjà annulée' }); return; }
    await prisma.recette.update({
      where: { id },
      data: { annulee: true, dateAnnulation: new Date(), annuleePar: req.user!.id },
    });
    auditDelete(req.user!.id, 'recettes', id, 'Recette annulée (contre-passation)');
    res.json({ message: 'Recette annulée (contre-passation)' });
  } catch (err) { res.status(500).json({ error: 'Erreur serveur' }); }
});

// Dépenses
router.get('/depenses', authenticate, authorize(...FINANCE_READ), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { date_debut, date_fin, type_depense, inclure_annulees } = req.query;
    const scope = facilityScope(req.user!, req.headers['x-facility-id']);
    const filters: Prisma.Sql[] = [Prisma.sql`1=1`];
    if (scope.kind === 'restricted') filters.push(Prisma.sql`facility_id = ${scope.facilityId}`);
    if (!inclure_annulees) filters.push(Prisma.sql`(annulee = FALSE OR annulee IS NULL)`);
    if (date_debut) filters.push(Prisma.sql`date_depense >= ${String(date_debut)}::date`);
    if (date_fin) filters.push(Prisma.sql`date_depense <= ${String(date_fin)}::date`);
    if (type_depense) filters.push(Prisma.sql`type_depense = ${String(type_depense)}`);
    const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT * FROM depenses
      WHERE ${Prisma.join(filters, ' AND ')}
      ORDER BY date_depense DESC, id DESC
    `;
    res.json(rows);
  } catch (err) { res.status(500).json({ error: 'Erreur serveur' }); }
});

router.post('/depenses', authenticate, authorize('admin', 'comptable'), validate(createDepenseSchema), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { type_depense, nature, montant, fournisseur, description, date_depense } = req.body;
    const scope = facilityScope(req.user!, req.headers['x-facility-id']);
    const created = await prisma.depense.create({
      data: {
        typeDepense: type_depense,
        nature: nature ?? null,
        montant,
        fournisseur: fournisseur ?? null,
        description: description ?? null,
        dateDepense: date_depense ? new Date(date_depense) : hospitalDate(),
        ...(scope.kind === 'restricted' ? { facilityId: scope.facilityId } : {}),
      },
    });
    auditCreate(req.user!.id, 'depenses', created.id, `Dépense ${type_depense}: ${montant} XAF`);
    res.status(201).json(created);
  } catch (err) { res.status(500).json({ error: 'Erreur serveur' }); }
});

router.delete('/depenses/:id', authenticate, authorize('admin'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    // SECURITY: Soft-delete via annulation (comptabilité exige conservation des écritures)
    const id = Number(req.params.id);
    const existing = await prisma.depense.findUnique({ where: { id }, select: { id: true, annulee: true } });
    if (!existing) { res.status(404).json({ error: 'Dépense non trouvée' }); return; }
    if (existing.annulee) { res.status(400).json({ error: 'Dépense déjà annulée' }); return; }
    await prisma.depense.update({
      where: { id },
      data: { annulee: true, dateAnnulation: new Date(), annuleePar: req.user!.id },
    });
    auditDelete(req.user!.id, 'depenses', id, 'Dépense annulée (contre-passation)');
    res.json({ message: 'Dépense annulée (contre-passation)' });
  } catch (err) { res.status(500).json({ error: 'Erreur serveur' }); }
});

// Sorties de fonds — espèces retirées de la caisse (versement banque, remise
// au directeur...). Ce n'est pas une charge : exclu du bilan, déduit du solde caisse.
router.get('/sorties-fonds', authenticate, authorize(...FINANCE_READ), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { date_debut, date_fin, inclure_annulees } = req.query;
    const scope = facilityScope(req.user!, req.headers['x-facility-id']);
    const filters: Prisma.Sql[] = [Prisma.sql`1=1`];
    if (scope.kind === 'restricted') filters.push(Prisma.sql`s.facility_id = ${scope.facilityId}`);
    if (!inclure_annulees) filters.push(Prisma.sql`(s.annulee = FALSE OR s.annulee IS NULL)`);
    if (date_debut) filters.push(Prisma.sql`s.date_sortie >= ${String(date_debut)}::date`);
    if (date_fin) filters.push(Prisma.sql`s.date_sortie <= ${String(date_fin)}::date`);
    const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT s.*, u.nom as auteur_nom, u.prenom as auteur_prenom
      FROM sorties_fonds s
      LEFT JOIN users u ON s.created_by = u.id
      WHERE ${Prisma.join(filters, ' AND ')}
      ORDER BY s.date_sortie DESC, s.id DESC
    `;
    res.json(rows);
  } catch (err) { res.status(500).json({ error: 'Erreur serveur' }); }
});

router.post('/sorties-fonds', authenticate, authorize('admin', 'comptable'), validate(createSortieFondsSchema), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { montant, motif, beneficiaire, description, date_sortie, est_depense, type_depense } = req.body;
    const scope = facilityScope(req.user!, req.headers['x-facility-id']);
    // Garde-fou : on ne sort pas plus d'espèces qu'il n'y en a en caisse.
    const { solde } = await computeCaisseJour(scope);
    if (Number(montant) > solde) {
      res.status(400).json({ error: `Solde de caisse insuffisant (${solde} XAF disponibles)` });
      return;
    }
    const dateSortie = date_sortie ? new Date(date_sortie) : hospitalDate();
    const facilityData = scope.kind === 'restricted' ? { facilityId: scope.facilityId } : {};
    // Une sortie qui est une charge crée la dépense liée dans la même transaction.
    const created = await prisma.$transaction(async (tx) => {
      const depense = est_depense
        ? await tx.depense.create({
            data: {
              typeDepense: type_depense,
              nature: motif,
              montant,
              fournisseur: beneficiaire ?? null,
              description: description ?? null,
              dateDepense: dateSortie,
              ...facilityData,
            },
          })
        : null;
      return tx.sortieFonds.create({
        data: {
          montant,
          motif,
          beneficiaire: beneficiaire ?? null,
          description: description ?? null,
          dateSortie,
          createdBy: req.user!.id,
          depenseId: depense?.id ?? null,
          ...facilityData,
        },
      });
    });
    auditCreate(req.user!.id, 'sorties_fonds', created.id, `Sortie de fonds ${motif}: ${montant} XAF${est_depense ? ' (dépense)' : ''}`);
    res.status(201).json(created);
  } catch (err) { res.status(500).json({ error: 'Erreur serveur' }); }
});

router.delete('/sorties-fonds/:id', authenticate, authorize('admin'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    // SECURITY: Soft-delete via annulation (comptabilité exige conservation des écritures)
    const id = Number(req.params.id);
    const existing = await prisma.sortieFonds.findUnique({ where: { id }, select: { id: true, annulee: true, depenseId: true } });
    if (!existing) { res.status(404).json({ error: 'Sortie de fonds non trouvée' }); return; }
    if (existing.annulee) { res.status(400).json({ error: 'Sortie de fonds déjà annulée' }); return; }
    const annulation = { annulee: true, dateAnnulation: new Date(), annuleePar: req.user!.id };
    await prisma.$transaction([
      prisma.sortieFonds.update({ where: { id }, data: annulation }),
      ...(existing.depenseId ? [prisma.depense.update({ where: { id: existing.depenseId }, data: annulation })] : []),
    ]);
    auditDelete(req.user!.id, 'sorties_fonds', id, 'Sortie de fonds annulée (contre-passation)');
    res.json({ message: 'Sortie de fonds annulée (contre-passation)' });
  } catch (err) { res.status(500).json({ error: 'Erreur serveur' }); }
});

// Mouvements d'espèces sur des plages de dates (hors annulées). Les sorties
// liées à une dépense sont exclues : la dépense réduit déjà la caisse.
async function sumMouvements(scope: ReturnType<typeof facilityScope>, recetteDates: Prisma.Sql, depenseDates: Prisma.Sql, sortieDates: Prisma.Sql) {
  const facilityClause = scope.kind === 'restricted'
    ? Prisma.sql`AND facility_id = ${scope.facilityId}`
    : Prisma.empty;
  const [r] = await prisma.$queryRaw<Array<{ total: string | number }>>`
    SELECT COALESCE(SUM(montant), 0) as total FROM recettes
    WHERE ${recetteDates} AND mode_paiement = 'especes' AND (annulee = FALSE OR annulee IS NULL) ${facilityClause}`;
  const [d] = await prisma.$queryRaw<Array<{ total: string | number }>>`
    SELECT COALESCE(SUM(montant), 0) as total FROM depenses
    WHERE ${depenseDates} AND (annulee = FALSE OR annulee IS NULL) ${facilityClause}`;
  const [x] = await prisma.$queryRaw<Array<{ total: string | number }>>`
    SELECT COALESCE(SUM(montant), 0) as total FROM sorties_fonds
    WHERE ${sortieDates} AND (annulee = FALSE OR annulee IS NULL) AND depense_id IS NULL ${facilityClause}`;
  return { recettes: Number(r.total), depenses: Number(d.total), sorties: Number(x.total) };
}

// Caisse : report = solde compté à la dernière clôture + mouvements saisis
// depuis cette clôture mais datés d'avant aujourd'hui ; jour = mouvements
// saisis depuis la clôture et datés d'aujourd'hui.
//
// La coupure est l'INSTANT de la clôture (created_at), pas sa date : un
// encaissement fait après la clôture du jour entre dans la clôture suivante.
// Avant, il restait affiché ce jour-là (déjà clôturé, 409) puis disparaissait
// du report du lendemain, qui ne comptait que les mouvements datés d'après.
async function computeCaisseJour(scope: ReturnType<typeof facilityScope>) {
  const today = hospitalToday();
  const clotureFacility = scope.kind === 'restricted'
    ? Prisma.sql`WHERE facility_id = ${scope.facilityId}`
    : Prisma.empty;
  const [derniere] = await prisma.$queryRaw<Array<{ created_at: Date; solde_compte: string | number }>>`
    SELECT created_at, solde_compte FROM clotures_caisse
    ${clotureFacility}
    ORDER BY created_at DESC, id DESC LIMIT 1`;
  const base = derniere ? Number(derniere.solde_compte) : 0;
  const depuis = derniere ? Prisma.sql`created_at > ${derniere.created_at}` : Prisma.sql`TRUE`;
  const avant = await sumMouvements(
    scope,
    Prisma.sql`${depuis} AND date_recette < ${today}::date`,
    Prisma.sql`${depuis} AND date_depense < ${today}::date`,
    Prisma.sql`${depuis} AND date_sortie < ${today}::date`,
  );
  const report = base + avant.recettes - avant.depenses - avant.sorties;
  const jour = await sumMouvements(
    scope,
    Prisma.sql`${depuis} AND date_recette >= ${today}::date`,
    Prisma.sql`${depuis} AND date_depense >= ${today}::date`,
    Prisma.sql`${depuis} AND date_sortie >= ${today}::date`,
  );
  return { date: today, report, ...jour, solde: report + jour.recettes - jour.depenses - jour.sorties };
}

// Caisse — exclude annulled records
router.get('/caisse', authenticate, authorize(...FINANCE_READ), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    res.json(await computeCaisseJour(facilityScope(req.user!, req.headers['x-facility-id'])));
  } catch (err) { res.status(500).json({ error: 'Erreur serveur' }); }
});

// Clôtures de caisse
router.get('/caisse/clotures', authenticate, authorize(...FINANCE_READ), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const scope = facilityScope(req.user!, req.headers['x-facility-id']);
    const facilityClause = scope.kind === 'restricted'
      ? Prisma.sql`WHERE c.facility_id = ${scope.facilityId}`
      : Prisma.empty;
    const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`
      SELECT c.*, u.nom as auteur_nom, u.prenom as auteur_prenom
      FROM clotures_caisse c
      LEFT JOIN users u ON c.created_by = u.id
      ${facilityClause}
      ORDER BY c.date_cloture DESC, c.id DESC
      LIMIT 100`;
    res.json(rows);
  } catch (err) { res.status(500).json({ error: 'Erreur serveur' }); }
});

router.post('/caisse/cloture', authenticate, authorize('admin', 'comptable'), validate(createClotureCaisseSchema), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { solde_compte, commentaire } = req.body;
    const scope = facilityScope(req.user!, req.headers['x-facility-id']);
    const c = await computeCaisseJour(scope);
    const ecart = Number(solde_compte) - c.solde;
    if (ecart !== 0 && !commentaire) {
      res.status(400).json({ error: `Écart de ${ecart} XAF : un commentaire est requis` });
      return;
    }
    const facilityId = scope.kind === 'restricted' ? scope.facilityId : null;
    const dejaFermee = await prisma.clotureCaisse.findFirst({
      where: { dateCloture: new Date(c.date), facilityId },
      select: { id: true },
    });
    if (dejaFermee) { res.status(409).json({ error: "La caisse est déjà clôturée pour aujourd'hui" }); return; }
    const created = await prisma.clotureCaisse.create({
      data: {
        dateCloture: new Date(c.date),
        report: c.report,
        recettes: c.recettes,
        depenses: c.depenses,
        sorties: c.sorties,
        soldeTheorique: c.solde,
        soldeCompte: solde_compte,
        ecart,
        commentaire: commentaire ?? null,
        createdBy: req.user!.id,
        ...(facilityId !== null ? { facilityId } : {}),
      },
    });
    auditCreate(req.user!.id, 'clotures_caisse', created.id, `Clôture de caisse ${c.date}: compté ${solde_compte} XAF, écart ${ecart} XAF`);
    res.status(201).json(created);
  } catch (err) { res.status(500).json({ error: 'Erreur serveur' }); }
});


// Bilan — exclude annulled records
router.get('/bilan', authenticate, authorize(...FINANCE_READ), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { annee, mois } = req.query;
    const year = Number(annee) || new Date().getFullYear();
    const month = Number(mois) || new Date().getMonth() + 1;
    const debut = `${year}-${String(month).padStart(2, '0')}-01`;
    const fin = lastDayOfMonth(year, month);
    const recettes = await prisma.$queryRaw<Array<{ total: string | number; type_acte: string }>>`
      SELECT COALESCE(SUM(montant), 0) as total, type_acte
      FROM recettes
      WHERE date_recette >= ${debut}::date
        AND date_recette <= ${fin}::date
        AND (annulee = FALSE OR annulee IS NULL)
      GROUP BY type_acte
    `;
    const depenses = await prisma.$queryRaw<Array<{ total: string | number; type_depense: string }>>`
      SELECT COALESCE(SUM(montant), 0) as total, type_depense
      FROM depenses
      WHERE date_depense >= ${debut}::date
        AND date_depense <= ${fin}::date
        AND (annulee = FALSE OR annulee IS NULL)
      GROUP BY type_depense
    `;
    const recettesOut = recettes.map(r => ({ total: Number(r.total), type_acte: r.type_acte }));
    const depensesOut = depenses.map(d => ({ total: Number(d.total), type_depense: d.type_depense }));
    const totalRecettes = recettesOut.reduce((sum, r) => sum + r.total, 0);
    const totalDepenses = depensesOut.reduce((sum, d) => sum + d.total, 0);
    res.json({ periode: { debut, fin }, recettes: recettesOut, depenses: depensesOut, totalRecettes, totalDepenses, resultatNet: totalRecettes - totalDepenses });
  } catch (err) { res.status(500).json({ error: 'Erreur serveur' }); }
});

export default router;
