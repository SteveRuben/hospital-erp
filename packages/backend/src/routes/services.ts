import { Router } from 'express';
import { prisma } from '../config/db.js';
import { authenticate, authorize, AuthRequest } from '../middleware/auth.js';
import { asyncHandler } from '../middleware/asyncHandler.js';
import { facilityScope, facilityWhere } from '../services/facility-scope.js';
import { clearPublicProfileCache } from '../services/public-profile.js';

const router = Router();
// The public front page shows names, contact and services: refresh it after a change.
router.use((req, res, next) => { if (req.method !== 'GET') res.on('finish', clearPublicProfileCache); next(); });

// Get all services (hierarchical — parents with children)
// The pages read snake_case (parent_id…) but Prisma returns camelCase: every
// sub-department showed as top-level, and the edit form saved parent_id null,
// detaching it from its parent. Send both spellings.
type ServiceRow = { parentId: number | null; facilityId: number | null; chefMedecinUserId: number | null; createdAt: Date };
function serviceSnake<T extends ServiceRow>(s: T) {
  return { ...s, parent_id: s.parentId, facility_id: s.facilityId, chef_medecin_user_id: s.chefMedecinUserId, created_at: s.createdAt };
}

router.get('/', authenticate, asyncHandler(async (req, res) => {
  const { flat, actif } = req.query;
  const scope = facilityScope((req as AuthRequest).user!, req.headers['x-facility-id']);

  try {
    const where: any = {};
    if (actif !== 'false') where.actif = true;
    facilityWhere(scope, where);
    
    const services = await prisma.service.findMany({
      where,
      orderBy: [{ nom: 'asc' }],
    });
    res.json(services.map(serviceSnake));
  } catch (err) {
    // Fallback if new columns don't exist yet
    console.error('[SERVICES] Error:', err);
    try {
      const rows = await prisma.$queryRaw<Array<Record<string, unknown>>>`SELECT * FROM services ORDER BY nom ASC`;
      res.json(rows);
    } catch {
      res.json([]);
    }
  }
}));

// Get service tree (parents + their children grouped)
router.get('/tree', authenticate, asyncHandler(async (_req, res) => {
  const parents = await prisma.$queryRaw<Array<Record<string, unknown>>>`
    SELECT s.*,
           (SELECT COUNT(*) FROM services sub WHERE sub.parent_id = s.id AND sub.actif = TRUE)::int as nb_sous_services,
           (SELECT COALESCE(SUM(sub.prix), 0) FROM services sub WHERE sub.parent_id = s.id AND sub.actif = TRUE) as total_prix_sous
    FROM services s
    WHERE s.parent_id IS NULL AND s.actif = TRUE
    ORDER BY s.poids DESC, s.nom ASC
  `;

  const children = await prisma.$queryRaw<Array<Record<string, unknown>>>`
    SELECT * FROM services WHERE parent_id IS NOT NULL AND actif = TRUE ORDER BY poids DESC, nom ASC
  `;

  const tree = (parents as any[]).map(p => ({
    ...p,
    sous_services: (children as any[]).filter(c => c.parent_id === p.id),
  }));

  res.json(tree);
}));

// Get single service with stats + children
router.get('/:id', authenticate, asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const service = await prisma.service.findUnique({ where: { id } });
  if (!service) { res.status(404).json({ error: 'Service non trouvé' }); return; }

  const [stats] = await prisma.$queryRaw<Array<{ nb_consultations: bigint; nb_patients: bigint; recettes: string | number }>>`
    SELECT COUNT(DISTINCT c.id)::bigint as nb_consultations,
           COUNT(DISTINCT c.patient_id)::bigint as nb_patients,
           COALESCE(SUM(r.montant), 0) as recettes
    FROM consultations c
    LEFT JOIN recettes r ON r.service_id = c.service_id
    WHERE c.service_id = ${id}
  `;

  const sousServices = await prisma.$queryRaw<Array<Record<string, unknown>>>`
    SELECT * FROM services WHERE parent_id = ${id} ORDER BY poids DESC, nom ASC
  `;

  res.json({
    ...serviceSnake(service),
    sous_services: sousServices,
    stats: {
      nb_consultations: Number(stats?.nb_consultations ?? 0),
      nb_patients: Number(stats?.nb_patients ?? 0),
      recettes: Number(stats?.recettes ?? 0),
    },
  });
}));

// Create service (with optional parent, prix, poids)
// Side effect: auto-creates a `service`-type chat channel so staff have an
// instant communication space for that service. Only top-level services get
// a channel (sub-services share their parent's channel — avoids clutter).
// The creator becomes the initial member; the admin invites others from the
// chat UI. The channel creation is best-effort: a failure must not block
// service creation, the admin can always create the channel manually.
router.post('/', authenticate, authorize('admin'), asyncHandler(async (req: AuthRequest, res) => {
  const { nom, description, parent_id, prix, poids, code } = req.body;
  if (!nom) { res.status(400).json({ error: 'Nom requis' }); return; }

  const created = await prisma.service.create({
    data: {
      nom,
      description: description || null,
      parentId: parent_id ? Number(parent_id) : null,
      prix: prix ? Number(prix) : 0,
      poids: poids ? Number(poids) : 0,
      code: code || null,
    },
  });

  // Only top-level services get a chat channel.
  if (!created.parentId) {
    try {
      await prisma.channel.create({
        data: {
          type: 'service',
          name: created.nom.substring(0, 200),
          description: created.description?.substring(0, 1000) ?? null,
          serviceId: created.id,
          createdBy: req.user!.id,
          members: { create: [{ userId: req.user!.id }] },
        },
      });
    } catch (err) {
      console.error('[SERVICES] auto chat channel creation failed:', err);
    }
  }

  res.status(201).json(created);
}));

// Update service
router.put('/:id', authenticate, authorize('admin'), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const { nom, description, parent_id, prix, poids, code, actif, chef_medecin_user_id } = req.body;

  // Build update data
  const existing = await prisma.service.findUnique({ where: { id } });
  if (!existing) { res.status(404).json({ error: 'Service non trouvé' }); return; }

  const data: any = {};
  if (nom !== undefined) data.nom = nom;
  if (description !== undefined) data.description = description || null;
  if (parent_id !== undefined) data.parentId = parent_id ? Number(parent_id) : null;
  if (prix !== undefined) data.prix = Number(prix) || 0;
  if (poids !== undefined) data.poids = Number(poids) || 0;
  if (code !== undefined) data.code = code || null;
  if (actif !== undefined) data.actif = Boolean(actif);

  // Phase 2 bis: chef médecin. Empty / null clears the link. Any other
  // value must resolve to an existing User with role='medecin'.
  if (chef_medecin_user_id !== undefined) {
    if (chef_medecin_user_id === null || chef_medecin_user_id === '') {
      data.chefMedecinUserId = null;
    } else {
      const uid = Number(chef_medecin_user_id);
      const chef = await prisma.user.findFirst({ where: { id: uid, role: 'medecin' }, select: { id: true } });
      if (!chef) { res.status(400).json({ error: 'chef_medecin_user_id doit cibler un médecin existant' }); return; }
      data.chefMedecinUserId = uid;
    }
  }

  const updated = await prisma.service.update({ where: { id }, data });
  res.json(updated);
}));

// Toggle active
router.patch('/:id/toggle', authenticate, authorize('admin'), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  const existing = await prisma.service.findUnique({ where: { id } });
  if (!existing) { res.status(404).json({ error: 'Service non trouvé' }); return; }
  const updated = await prisma.service.update({ where: { id }, data: { actif: !existing.actif } });
  res.json(updated);
}));

// Delete service
router.delete('/:id', authenticate, authorize('admin'), asyncHandler(async (req, res) => {
  const id = Number(req.params.id);
  // Move children to no parent before deleting
  await prisma.$executeRaw`UPDATE services SET parent_id = NULL WHERE parent_id = ${id}`;
  try {
    await prisma.service.delete({ where: { id } });
    res.json({ message: 'Service supprimé' });
  } catch {
    res.status(404).json({ error: 'Service non trouvé ou utilisé par des consultations' });
  }
}));

export default router;
