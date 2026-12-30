import { Router, Request, Response } from 'express';
import crypto from 'crypto';
import argon2 from 'argon2';
import { prisma } from '../config/db.js';
import { Prisma } from '@prisma/client';
import { authenticate, authorize, generateToken, AuthRequest } from '../middleware/auth.js';
import { validate, loginSchema, createUserSchema } from '../middleware/validation.js';
import { validatePassword } from '../middleware/security.js';
import { UserRole } from '../types/index.js';
import { facilityScope } from '../services/facility-scope.js';
import { blacklistToken, invalidateUserSessions, recordActivity } from '../services/session.js';
import { setSessionCookie, clearSessionCookie, wantsBearer } from '../services/auth-cookie.js';
import { logAudit } from '../services/audit.js';
import mfa from '../services/mfa.js';
import { lockRemainingMs, recordLoginFailure, clearLoginFailures } from '../services/login-lockout.js';

const MFA_MAX_ATTEMPTS = 5;
const accountLocked = (res: Response, ms: number) => {
  res.status(429).json({ error: `Compte temporairement verrouillé après trop d'échecs, réessayez dans ${Math.ceil(ms / 60000)} min`, code: 'ACCOUNT_LOCKED' });
};

const router = Router();

// Argon2 configuration (OWASP recommended)
const ARGON2_OPTIONS = { type: argon2.argon2id, memoryCost: 65536, timeCost: 3, parallelism: 1 };

/**
 * Verify password — supports both argon2 (new) and bcrypt (legacy) hashes.
 * If a bcrypt hash is verified successfully, it's automatically rehashed with argon2.
 */
async function verifyPassword(hash: string, password: string, userId?: number): Promise<boolean> {
  if (hash.startsWith('$argon2')) {
    return argon2.verify(hash, password);
  }
  if (hash.startsWith('$2a$') || hash.startsWith('$2b$')) {
    try {
      const bcryptjs = await import('bcryptjs');
      const valid = await bcryptjs.default.compare(password, hash);
      if (valid && userId) {
        const newHash = await argon2.hash(password, ARGON2_OPTIONS);
        await prisma.user.update({ where: { id: userId }, data: { password: newHash } });
      }
      return valid;
    } catch {
      return false;
    }
  }
  return false;
}

// MFA challenge store (opaque IDs to prevent user enumeration)
const mfaChallenges = new Map<string, { userId: number; username: string; expires: number; attempts: number }>();

setInterval(() => {
  const now = Date.now();
  for (const [id, ch] of mfaChallenges) {
    if (ch.expires < now) mfaChallenges.delete(id);
  }
}, 5 * 60 * 1000).unref();

const COMMON_PASSWORDS = new Set([
  'password', '123456', '12345678', 'qwerty', 'abc123', 'monkey', '1234567',
  'letmein', 'trustno1', 'dragon', 'baseball', 'iloveyou', 'master', 'sunshine',
  'ashley', 'michael', 'shadow', '123123', '654321', 'superman', 'qazwsx',
  'football', 'password1', 'password123', 'admin123', 'admin1234', 'welcome',
  'welcome1', 'p@ssw0rd', 'passw0rd', 'changeme', 'hospital', 'hospital123',
  'medecin', 'medecin123', 'docteur', 'docteur123', '12345', '1234567890',
]);

function isCommonPassword(password: string): boolean {
  return COMMON_PASSWORDS.has(password.toLowerCase());
}

// Login — with MFA support
router.post('/login', validate(loginSchema), async (req: Request, res: Response): Promise<void> => {
  try {
    const { username, password, mfa_token } = req.body;

    const lockedMs = lockRemainingMs(username);
    if (lockedMs > 0) { accountLocked(res, lockedMs); return; }

    const user = await prisma.user.findUnique({ where: { username } });

    if (!user) {
      await argon2.hash('dummy', ARGON2_OPTIONS);
      recordLoginFailure(username);
      res.status(401).json({ error: 'Identifiants invalides' });
      return;
    }

    const validPassword = await verifyPassword(user.password, password, user.id);

    if (!validPassword) {
      recordLoginFailure(username);
      console.warn(`[SECURITY] Failed login attempt for user: ${username} from IP: ${req.ip}`);
      await logAudit({ userId: user.id, action: 'login', tableName: 'users', recordId: user.id, details: `Failed login from IP: ${req.ip}`, ip: req.ip || undefined });
      res.status(401).json({ error: 'Identifiants invalides' });
      return;
    }

    // Suspended accounts pass the password check but are refused here so the
    // audit trail captures the attempted use of valid credentials separately
    // from a wrong-password failure.
    if (user.suspended) {
      console.warn(`[SECURITY] Login attempt on suspended account: ${username} from IP: ${req.ip}`);
      await logAudit({ userId: user.id, action: 'login', tableName: 'users', recordId: user.id, details: `Suspended account login attempt from IP: ${req.ip}`, ip: req.ip || undefined });
      res.status(403).json({ error: 'Compte suspendu — contactez un administrateur' });
      return;
    }

    if (user.mfaEnabled) {
      if (!mfa_token) {
        const challengeId = crypto.randomUUID();
        mfaChallenges.set(challengeId, { userId: user.id, username: user.username, expires: Date.now() + 5 * 60 * 1000, attempts: 0 });
        res.json({ mfa_required: true, challenge_id: challengeId });
        return;
      }
      const secret = await mfa.getMfaSecret(user.id);
      if (!secret || !mfa.verifyToken(mfa_token, secret)) {
        recordLoginFailure(username);
        res.status(401).json({ error: 'Code MFA invalide' });
        return;
      }
    }

    clearLoginFailures(username);
    const token = generateToken({ ...user, facilityId: user.facilityId ?? undefined }, user.must_change_password ?? false);
    await recordActivity(user.id);

    await logAudit({ userId: user.id, action: 'login', tableName: 'users', recordId: user.id, details: `Successful login from IP: ${req.ip}`, ip: req.ip || undefined });

    setSessionCookie(res, token);
    res.json({
      ...(wantsBearer(req) ? { token } : {}),
      user: {
        id: user.id,
        username: user.username,
        role: user.role,
        facilityId: user.facilityId ?? null,
        nom: user.nom,
        prenom: user.prenom,
        must_change_password: user.must_change_password ?? false,
        mfa_enabled: user.mfaEnabled ?? false,
        onboarding_dismissed_at: user.onboardingDismissedAt ?? null,
        mention_handle: user.mentionHandle ?? null,
      }
    });
  } catch (err) {
    console.error('Login error:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Complete MFA login with challenge_id + mfa_token
router.post('/login/mfa', async (req: Request, res: Response): Promise<void> => {
  try {
    const { challenge_id, mfa_token } = req.body;
    if (!challenge_id || !mfa_token) { res.status(400).json({ error: 'challenge_id et mfa_token requis' }); return; }

    const challenge = mfaChallenges.get(challenge_id);
    if (!challenge || challenge.expires < Date.now()) {
      mfaChallenges.delete(challenge_id);
      res.status(401).json({ error: 'Challenge expiré, reconnectez-vous' });
      return;
    }

    const lockedMs = lockRemainingMs(challenge.username);
    if (lockedMs > 0) { mfaChallenges.delete(challenge_id); accountLocked(res, lockedMs); return; }

    const secret = await mfa.getMfaSecret(challenge.userId);
    if (!secret || !mfa.verifyToken(mfa_token, secret)) {
      // A 6-digit code has a million values: cap the guesses per challenge.
      challenge.attempts++;
      if (challenge.attempts >= MFA_MAX_ATTEMPTS) mfaChallenges.delete(challenge_id);
      recordLoginFailure(challenge.username);
      res.status(401).json({ error: 'Code MFA invalide' });
      return;
    }

    mfaChallenges.delete(challenge_id);
    clearLoginFailures(challenge.username);

    const user = await prisma.user.findUnique({
      where: { id: challenge.userId },
      select: { id: true, username: true, role: true, nom: true, prenom: true, must_change_password: true, mfaEnabled: true, onboardingDismissedAt: true, mentionHandle: true, facilityId: true },
    });
    if (!user) { res.status(401).json({ error: 'Utilisateur non trouvé' }); return; }

    const token = generateToken({ ...user, facilityId: user.facilityId ?? undefined }, user.must_change_password ?? false);
    await recordActivity(user.id);

    await logAudit({ userId: user.id, action: 'login', tableName: 'users', recordId: user.id, details: 'MFA login completed' });

    setSessionCookie(res, token);
    res.json({
      ...(wantsBearer(req) ? { token } : {}),
      user: {
        id: user.id, username: user.username, role: user.role,
        facilityId: user.facilityId ?? null,
        nom: user.nom, prenom: user.prenom,
        must_change_password: user.must_change_password ?? false,
        mfa_enabled: user.mfaEnabled ?? false,
        onboarding_dismissed_at: user.onboardingDismissedAt ?? null,
        mention_handle: user.mentionHandle ?? null,
      }
    });
  } catch (err) {
    console.error('MFA login error:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Move a token kept by an older version of the app (in page storage) into
// the httpOnly cookie, so signed-in users are not logged out by the upgrade.
// Only a bearer token is accepted; it must pass authenticate like any call.
router.post('/session', authenticate, (req: AuthRequest, res: Response): void => {
  if (!req.token || !(req.headers.authorization ?? '').startsWith('Bearer ')) { res.status(400).json({ error: 'Jeton requis' }); return; }
  setSessionCookie(res, req.token);
  res.json({ message: 'Session enregistrée' });
});

// Logout — blacklist current token
router.post('/logout', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (req.token) {
      await blacklistToken(req.token, 8 * 60 * 60 * 1000);
    }
    await invalidateUserSessions(req.user!.id);
    await logAudit({ userId: req.user!.id, action: 'logout', tableName: 'users', recordId: req.user!.id });
    clearSessionCookie(res);
    res.json({ message: 'Déconnexion réussie' });
  } catch (err) {
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// MFA Setup — generate secret and QR code
router.post('/mfa/setup', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const alreadyEnabled = await mfa.isMfaEnabled(req.user!.id);
    if (alreadyEnabled) {
      res.status(400).json({ error: 'MFA déjà activé' });
      return;
    }

    const { secret, otpauthUrl } = mfa.generateSecret(req.user!.username);
    const qrCode = await mfa.generateQRCode(otpauthUrl);

    await prisma.user.update({ where: { id: req.user!.id }, data: { mfaSecret: secret } });

    res.json({ secret, qrCode, otpauthUrl });
  } catch (err) {
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// MFA Verify — confirm setup with a valid token
// Confirming or removing the second factor checks a password or a code:
// limited per user like login (10 failures / 15 min lock it for 15 min), on
// its own counter so a typo here never locks the user out of signing in.
const mfaGuessKey = (userId: number) => `\u0000mfa-confirm:${userId}`;
function mfaLocked(req: AuthRequest, res: Response): boolean {
  const ms = lockRemainingMs(mfaGuessKey(req.user!.id));
  if (ms <= 0) return false;
  res.status(429).json({ error: `Trop d'essais. Réessayez dans ${Math.ceil(ms / 60000)} minute(s).`, code: 'MFA_LOCKED' });
  return true;
}
function mfaFailed(req: AuthRequest, res: Response, status: number, error: string): void {
  recordLoginFailure(mfaGuessKey(req.user!.id));
  res.status(status).json({ error });
}

router.post('/mfa/verify', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { token } = req.body;
    if (!token) { res.status(400).json({ error: 'Code MFA requis' }); return; }
    if (mfaLocked(req, res)) return;

    const secret = await mfa.getMfaSecret(req.user!.id);
    if (!secret) { res.status(400).json({ error: 'MFA non configuré' }); return; }

    if (!mfa.verifyToken(token, secret)) { mfaFailed(req, res, 401, 'Code MFA invalide'); return; }
    clearLoginFailures(mfaGuessKey(req.user!.id));

    await mfa.enableMfa(req.user!.id, secret);
    await logAudit({ userId: req.user!.id, action: 'mfa_setup', tableName: 'users', recordId: req.user!.id, details: 'MFA enabled' });

    res.json({ message: 'MFA activé avec succès' });
  } catch (err) {
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// MFA Disable
router.post('/mfa/disable', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { user_id, password, mfa_token } = req.body;
    const isAdmin = req.user!.role === 'admin' || req.user!.role === 'super_admin';
    const targetId = user_id && isAdmin ? Number(user_id) : req.user!.id;

    if (!password) { res.status(400).json({ error: 'Mot de passe requis pour désactiver MFA' }); return; }
    if (mfaLocked(req, res)) return;
    const u = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { password: true } });
    if (!u) { res.status(404).json({ error: 'Utilisateur non trouvé' }); return; }
    const valid = await verifyPassword(u.password, password);
    if (!valid) { mfaFailed(req, res, 401, 'Mot de passe incorrect'); return; }

    if (targetId === req.user!.id) {
      // A session and the password are not enough to remove the second
      // factor: a current code is required too.
      const ownSecret = await mfa.getMfaSecret(req.user!.id);
      if (ownSecret) {
        if (!mfa_token) { res.status(400).json({ error: 'Votre code MFA actuel est requis pour désactiver le MFA' }); return; }
        if (!mfa.verifyToken(mfa_token, ownSecret)) { mfaFailed(req, res, 401, 'Code MFA invalide'); return; }
      }
    } else {
      // Same limits as every other user-admin action: no super admin account,
      // no account of another facility.
      if (await denySuperAdminTarget(req, res, targetId)) return;
      const adminMfaEnabled = await mfa.isMfaEnabled(req.user!.id);
      if (adminMfaEnabled) {
        if (!mfa_token) { res.status(400).json({ error: 'Votre code MFA est requis pour désactiver le MFA d\'un autre utilisateur' }); return; }
        const adminSecret = await mfa.getMfaSecret(req.user!.id);
        if (!adminSecret || !mfa.verifyToken(mfa_token, adminSecret)) { mfaFailed(req, res, 401, 'Code MFA admin invalide'); return; }
      }
    }

    clearLoginFailures(mfaGuessKey(req.user!.id));
    await mfa.disableMfa(targetId);
    await logAudit({ userId: req.user!.id, action: 'mfa_setup', tableName: 'users', recordId: targetId, details: `MFA disabled for user ${targetId}${targetId !== req.user!.id ? ' (by admin)' : ''}` });

    res.json({ message: 'MFA désactivé' });
  } catch (err) {
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Get current user
router.get('/me', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const user = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: { id: true, username: true, role: true, nom: true, prenom: true, telephone: true, mfaEnabled: true, onboardingDismissedAt: true, mentionHandle: true },
    });

    if (!user) {
      res.status(404).json({ error: 'Utilisateur non trouvé' });
      return;
    }

    res.json({ ...user, mfa_enabled: user.mfaEnabled, onboarding_dismissed_at: user.onboardingDismissedAt, mention_handle: user.mentionHandle });
  } catch (err) {
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Dismiss the onboarding wizard for this admin. Sets onboarding_dismissed_at
// to now() so the wizard stops auto-popping for the 7-day cooldown enforced
// client-side. The banner in Layout stays visible until the establishment
// data is actually filled in (nom_etablissement !== default).
router.post('/dismiss-onboarding', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const updated = await prisma.user.update({
      where: { id: req.user!.id },
      data: { onboardingDismissedAt: new Date() },
      select: { onboardingDismissedAt: true },
    });
    await logAudit({ userId: req.user!.id, action: 'update', tableName: 'users', recordId: req.user!.id, details: 'onboarding wizard dismissed' });
    res.json({ onboarding_dismissed_at: updated.onboardingDismissedAt });
  } catch (err) {
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Create user (admin only)
// --- Tenant boundary for user administration -------------------------------
// A facility admin must never reach tenant level. Before this guard an admin
// could create a super_admin, promote anyone (themselves included), or reset
// the password of / impersonate a super_admin — impersonation returned a
// super_admin token outright. Only a super_admin grants or touches that role.
const USER_ROLES = ['admin', 'medecin', 'comptable', 'laborantin', 'reception', 'pharmacien', 'infirmier', 'super_admin', 'chef_pole'] as const;

/** Sends 403 and returns true when the caller may not act on this account. */
/**
 * Facility an admin's user administration is limited to, or null for "all"
 * (super_admin, or an admin with no facility, as in a single-hospital setup).
 */
function adminFacility(req: AuthRequest): number | null {
  const scope = facilityScope(req.user);
  return scope.kind === 'restricted' ? scope.facilityId : null;
}

/** Users an admin may list: their facility's, plus unassigned (legacy) accounts. */
export function userScopeWhere(req: AuthRequest): Prisma.UserWhereInput {
  const fid = adminFacility(req);
  return fid === null ? {} : { OR: [{ facilityId: fid }, { facilityId: null }] };
}

async function denySuperAdminTarget(req: AuthRequest, res: Response, targetId: number): Promise<boolean> {
  if (req.user!.role === 'super_admin') return false;
  const target = await prisma.user.findUnique({ where: { id: targetId }, select: { role: true, facilityId: true } });
  if (target?.role === 'super_admin') {
    console.warn(`[SECURITY] ${req.user!.username} (${req.user!.role}) tried to act on super_admin account #${targetId} via ${req.method} ${req.originalUrl}`);
    res.status(403).json({ error: 'Seul un super administrateur peut gérer ce compte' });
    return true;
  }
  // An admin manages the users of their own facility only.
  const fid = adminFacility(req);
  if (fid !== null && target?.facilityId != null && target.facilityId !== fid) {
    console.warn(`[SECURITY] ${req.user!.username} (facility ${fid}) tried to act on user #${targetId} of facility ${target.facilityId} via ${req.method} ${req.originalUrl}`);
    res.status(403).json({ error: 'Ce compte appartient à un autre établissement' });
    return true;
  }
  return false;
}

router.post('/users', authenticate, authorize('admin', 'super_admin'), validate(createUserSchema), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { username, password, role, nom, prenom, telephone, facility_id } = req.body;
    if (role === 'super_admin' && req.user!.role !== 'super_admin') {
      res.status(403).json({ error: 'Seul un super administrateur peut créer ce rôle' });
      return;
    }

    const passwordCheck = validatePassword(password);
    if (!passwordCheck.valid) {
      res.status(400).json({ error: passwordCheck.message });
      return;
    }

    if (isCommonPassword(password)) {
      res.status(400).json({ error: 'Ce mot de passe est trop courant, choisissez-en un plus sûr' });
      return;
    }

    const hashedPassword = await argon2.hash(password, ARGON2_OPTIONS);

    const created = await prisma.user.create({
      data: {
        username,
        password: hashedPassword,
        role,
        nom,
        prenom,
        telephone,
        // An admin creates users in their own facility; only a super admin picks one.
        ...((() => { const fid = req.user!.role === 'super_admin' ? facility_id : (adminFacility(req) ?? facility_id); return fid ? { facility: { connect: { id: Number(fid) } } } : {}; })()),
      },
      select: { id: true, username: true, role: true, nom: true, prenom: true },
    });

    await logAudit({ userId: req.user!.id, action: 'create', tableName: 'users', recordId: created.id, details: `Created user ${username} (${role})` });

    res.status(201).json(created);
  } catch (err: unknown) {
    if (err instanceof Error && (err.message.includes('unique') || err.message.includes('Unique'))) {
      res.status(400).json({ error: 'Nom d\'utilisateur déjà existant' });
      return;
    }
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Username typeahead for @mentions. Any authenticated user can query, but
// requires ≥2 chars of prefix to discourage full-roster enumeration. Returns
// the fields needed to render a mention chip. `mention_handle` is the user's
// custom handle when set, falling back to `username` in the client.
router.get('/users/lookup', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const q = String(req.query.q || '').trim();
    if (q.length < 2) { res.json([]); return; }
    const rows = await prisma.user.findMany({
      where: {
        OR: [
          { username: { contains: q, mode: 'insensitive' } },
          { mentionHandle: { contains: q, mode: 'insensitive' } },
          { nom: { contains: q, mode: 'insensitive' } },
          { prenom: { contains: q, mode: 'insensitive' } },
        ],
      },
      select: { id: true, username: true, mentionHandle: true, nom: true, prenom: true, role: true },
      orderBy: { username: 'asc' },
      take: 10,
    });
    // Client UI shows whichever handle the user types — return both so it can
    // render `@<handle or username>`.
    res.json(rows.map(r => ({ ...r, mention_handle: r.mentionHandle })));
  } catch {
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Self-service profile update. Locked-down field list — username and role are
// admin-controlled (changing your own role would be a privilege escalation
// hole), suspended is admin-controlled too.
router.put('/me', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { nom, prenom, telephone } = req.body as { nom?: string; prenom?: string; telephone?: string };
    const data: Parameters<typeof prisma.user.update>[0]['data'] = {};
    if (nom !== undefined) data.nom = String(nom).trim().substring(0, 100) || null;
    if (prenom !== undefined) data.prenom = String(prenom).trim().substring(0, 100) || null;
    if (telephone !== undefined) data.telephone = String(telephone).trim().substring(0, 20) || null;

    const before = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { nom: true, prenom: true, telephone: true } });
    const updated = await prisma.user.update({
      where: { id: req.user!.id },
      data,
      select: { id: true, username: true, role: true, nom: true, prenom: true, telephone: true, mfaEnabled: true, mentionHandle: true },
    });
    await logAudit({ userId: req.user!.id, action: 'update', tableName: 'users', recordId: req.user!.id, before: before as Record<string, unknown>, after: data as Record<string, unknown> });
    res.json({ ...updated, mfa_enabled: updated.mfaEnabled, mention_handle: updated.mentionHandle });
  } catch (err) {
    console.error('[AUTH] self-update failed:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Update the current user's @-mention handle. Validates the format and
// uniqueness via the partial unique index (the DB enforces it; we just
// translate the resulting error). Set to null to remove.
router.put('/me/mention-handle', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const raw = req.body?.mention_handle;
    if (raw === null || raw === '' || raw === undefined) {
      await prisma.user.update({ where: { id: req.user!.id }, data: { mentionHandle: null } });
      res.json({ mention_handle: null });
      return;
    }
    const value = String(raw).trim();
    if (!/^[a-zA-Z0-9._-]{2,50}$/.test(value)) {
      res.status(400).json({ error: 'Le @-handle doit faire 2 à 50 caractères, lettres/chiffres/._- uniquement' });
      return;
    }
    try {
      await prisma.user.update({ where: { id: req.user!.id }, data: { mentionHandle: value } });
      res.json({ mention_handle: value });
    } catch (err: unknown) {
      // Unique constraint violation → 409 so the UI can show "déjà pris"
      if (err instanceof Error && (err.message.includes('Unique') || err.message.includes('unique'))) {
        res.status(409).json({ error: 'Ce @-handle est déjà utilisé par un autre utilisateur' });
        return;
      }
      throw err;
    }
  } catch (err) {
    console.error('[AUTH] mention handle update failed:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Get all users (admin only)
router.get('/users', authenticate, authorize('admin'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const users = await prisma.user.findMany({
      where: userScopeWhere(req),
      select: {
        id: true, username: true, role: true, nom: true, prenom: true, telephone: true,
        mfaEnabled: true, suspended: true, suspendedAt: true, createdAt: true,
        // Phase 2 bis fields — exposed so the admin UI can render and edit
        // the organisational hooks.
        specialite: true, serviceId: true, suppleantUserId: true,
        service: { select: { nom: true } },
        suppleant: { select: { id: true, nom: true, prenom: true } },
      },
      orderBy: { createdAt: 'desc' },
    });
    res.json(users.map(u => ({
      ...u,
      mfa_enabled: u.mfaEnabled,
      suspended_at: u.suspendedAt,
      created_at: u.createdAt,
      service_id: u.serviceId,
      suppleant_user_id: u.suppleantUserId,
      service_nom: u.service?.nom ?? null,
    })));
  } catch (err) {
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Admin: reset another user's password. Sets the new value, flips
// must_change_password=true so the target is forced to change at next login,
// invalidates every active session/token so the cached old creds stop working
// immediately. Audited with no plaintext in the log.
router.post('/users/:id/reset-password', authenticate, authorize('admin'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const id = Number(req.params.id);
    if (await denySuperAdminTarget(req, res, id)) return;
    if (id === req.user!.id) { res.status(400).json({ error: 'Utilisez /change-password pour votre propre compte' }); return; }
    const { new_password } = req.body as { new_password?: string };
    if (!new_password || typeof new_password !== 'string') { res.status(400).json({ error: 'new_password requis' }); return; }

    const passwordCheck = validatePassword(new_password);
    if (!passwordCheck.valid) { res.status(400).json({ error: passwordCheck.message }); return; }
    if (isCommonPassword(new_password)) { res.status(400).json({ error: 'Mot de passe trop courant' }); return; }

    const target = await prisma.user.findUnique({ where: { id }, select: { username: true } });
    if (!target) { res.status(404).json({ error: 'Utilisateur non trouvé' }); return; }

    const hashed = await argon2.hash(new_password, ARGON2_OPTIONS);
    await prisma.user.update({ where: { id }, data: { password: hashed, must_change_password: true } });
    // Sign every session/token the target has out — they MUST relog with the
    // new credentials (and then be forced through the change-password flow).
    await invalidateUserSessions(id);

    await logAudit({
      userId: req.user!.id, action: 'password_change', tableName: 'users', recordId: id,
      details: `Admin ${req.user!.username} reset password for ${target.username}; must_change_password=true`,
      ip: req.ip,
    });
    res.json({ ok: true });
  } catch (err) {
    console.error('[AUTH] reset-password failed:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Admin: suspend an account. The user is refused at login and every active
// session is invalidated. Self-suspension is rejected (would lock the only
// admin out of their own account).
router.post('/users/:id/suspend', authenticate, authorize('admin'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const id = Number(req.params.id);
    if (await denySuperAdminTarget(req, res, id)) return;
    if (id === req.user!.id) { res.status(400).json({ error: 'Vous ne pouvez pas suspendre votre propre compte' }); return; }

    const target = await prisma.user.findUnique({ where: { id }, select: { username: true, suspended: true } });
    if (!target) { res.status(404).json({ error: 'Utilisateur non trouvé' }); return; }
    if (target.suspended) { res.status(400).json({ error: 'Compte déjà suspendu' }); return; }

    await prisma.user.update({ where: { id }, data: { suspended: true, suspendedAt: new Date() } });
    await invalidateUserSessions(id);

    await logAudit({
      userId: req.user!.id, action: 'update', tableName: 'users', recordId: id,
      details: `Admin ${req.user!.username} suspended account ${target.username}`,
      ip: req.ip,
    });
    res.json({ ok: true });
  } catch (err) {
    console.error('[AUTH] suspend failed:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Admin: lift a suspension. The account remains in must_change_password state
// if it was set — we don't clear that here, only the suspended flag.
router.post('/users/:id/unsuspend', authenticate, authorize('admin'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const id = Number(req.params.id);
    if (await denySuperAdminTarget(req, res, id)) return;
    const target = await prisma.user.findUnique({ where: { id }, select: { username: true, suspended: true } });
    if (!target) { res.status(404).json({ error: 'Utilisateur non trouvé' }); return; }
    if (!target.suspended) { res.status(400).json({ error: 'Compte non suspendu' }); return; }

    await prisma.user.update({ where: { id }, data: { suspended: false, suspendedAt: null } });
    await logAudit({
      userId: req.user!.id, action: 'update', tableName: 'users', recordId: id,
      details: `Admin ${req.user!.username} reactivated account ${target.username}`,
      ip: req.ip,
    });
    res.json({ ok: true });
  } catch (err) {
    console.error('[AUTH] unsuspend failed:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Admin: audit trail for a user. Returns two streams in chronological order:
//   - actions BY the user (anything they did, userId = :id)
//   - actions ON the user (changes to their account row: tableName='users' AND recordId=:id)
// Paginated via ?limit (default 100, max 500) and ?before (ISO timestamp).
router.get('/users/:id/audit-log', authenticate, authorize('admin'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const id = Number(req.params.id);
    const limit = Math.min(500, Math.max(1, Number(req.query.limit) || 100));
    const before = req.query.before ? new Date(String(req.query.before)) : undefined;

    const where = {
      OR: [
        { userId: id },
        { tableName: 'users', recordId: id },
      ],
      ...(before ? { createdAt: { lt: before } } : {}),
    };
    const rows = await prisma.auditLog.findMany({
      where,
      include: { user: { select: { username: true, nom: true, prenom: true } } },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });
    res.json(rows.map(r => ({
      id: r.id, action: r.action, tableName: r.tableName, recordId: r.recordId,
      details: r.details, createdAt: r.createdAt,
      // Distinguish at a glance: "by" = the user did it, "on" = something happened to them
      direction: r.userId === id ? 'by' : 'on',
      actor_username: r.user?.username ?? null,
      actor_nom: r.user?.nom ?? null,
      actor_prenom: r.user?.prenom ?? null,
    })));
  } catch (err) {
    console.error('[AUTH] user audit-log failed:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Update user
router.put('/users/:id', authenticate, authorize('admin'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const id = Number(req.params.id);
    // Phase 2 bis: serviceId (the unit the user belongs to),
    // suppleantUserId (the medecin who covers their patients while
    // they're suspended), and specialite (the medecin's clinical
    // specialty) are now part of the user profile. Validate the FKs at
    // the boundary so a typo can't land an integrity-broken row.
    const { nom, prenom, telephone, role, specialite, service_id, suppleant_user_id } = req.body as {
      nom?: string; prenom?: string; telephone?: string; role?: string;
      specialite?: string | null;
      service_id?: number | string | null;
      suppleant_user_id?: number | string | null;
    };

    if (role !== undefined && !(USER_ROLES as readonly string[]).includes(role)) {
      res.status(400).json({ error: 'Rôle inconnu' });
      return;
    }
    if (role === 'super_admin' && req.user!.role !== 'super_admin') {
      res.status(403).json({ error: 'Seul un super administrateur peut attribuer ce rôle' });
      return;
    }
    if (await denySuperAdminTarget(req, res, id)) return;

    const before = await prisma.user.findUnique({
      where: { id },
      select: { nom: true, prenom: true, telephone: true, role: true, specialite: true, serviceId: true, suppleantUserId: true },
    });
    if (!before) { res.status(404).json({ error: 'Utilisateur non trouvé' }); return; }

    // Validate serviceId targets an existing service (when set).
    let serviceIdParsed: number | null | undefined = undefined;
    if (service_id !== undefined) {
      if (service_id === null || service_id === '') {
        serviceIdParsed = null;
      } else {
        const sid = Number(service_id);
        const svc = await prisma.service.findUnique({ where: { id: sid }, select: { id: true } });
        if (!svc) { res.status(400).json({ error: 'service_id introuvable' }); return; }
        serviceIdParsed = sid;
      }
    }

    // Validate suppleantUserId targets an existing medecin (when set),
    // and is not the user themselves (no self-substitution).
    let suppleantIdParsed: number | null | undefined = undefined;
    if (suppleant_user_id !== undefined) {
      if (suppleant_user_id === null || suppleant_user_id === '') {
        suppleantIdParsed = null;
      } else {
        const sid = Number(suppleant_user_id);
        if (sid === id) { res.status(400).json({ error: 'L\'utilisateur ne peut pas être son propre suppléant' }); return; }
        const sup = await prisma.user.findFirst({ where: { id: sid, role: 'medecin' }, select: { id: true } });
        if (!sup) { res.status(400).json({ error: 'suppleant_user_id doit cibler un médecin existant' }); return; }
        suppleantIdParsed = sid;
      }
    }

    const data: Parameters<typeof prisma.user.update>[0]['data'] = {};
    if (nom !== undefined) data.nom = nom;
    if (prenom !== undefined) data.prenom = prenom;
    if (telephone !== undefined) data.telephone = telephone;
    if (role !== undefined) data.role = role as any;
    if (specialite !== undefined) data.specialite = specialite ?? null;
    if (serviceIdParsed !== undefined) data.serviceId = serviceIdParsed;
    if (suppleantIdParsed !== undefined) data.suppleantUserId = suppleantIdParsed;

    const updated = await prisma.user.update({
      where: { id },
      data,
      select: {
        id: true, username: true, role: true, nom: true, prenom: true, telephone: true,
        specialite: true, serviceId: true, suppleantUserId: true,
      },
    });

    await logAudit({ userId: req.user!.id, action: 'update', tableName: 'users', recordId: id, before, after: data as Record<string, unknown> });
    // The role lives in the token: end the user's sessions so the old role
    // stops working now rather than when the token expires.
    if (data.role !== undefined && data.role !== before.role) await invalidateUserSessions(id);

    res.json(updated);
  } catch (err) {
    console.error('[AUTH] update user failed:', err);
    res.status(500).json({ error: 'Erreur serveur' });
  }
});

// Delete user
router.delete('/users/:id', authenticate, authorize('admin'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const id = Number(req.params.id);
    if (await denySuperAdminTarget(req, res, id)) return;
    try {
      const deleted = await prisma.user.delete({ where: { id }, select: { id: true, username: true } });
      await invalidateUserSessions(id);
      await logAudit({ userId: req.user!.id, action: 'delete', tableName: 'users', recordId: id, details: `Deleted user ${deleted.username}` });
      res.json({ message: 'Utilisateur supprimé' });
    } catch {
      res.status(404).json({ error: 'Utilisateur non trouvé' });
    }
  } catch (err) { res.status(500).json({ error: 'Erreur serveur' }); }
});

// Impersonate user (admin only)
router.post('/impersonate/:id', authenticate, authorize('admin'), async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    if (await denySuperAdminTarget(req, res, Number(req.params.id))) return;
    const target = await prisma.user.findUnique({
      where: { id: Number(req.params.id) },
      select: { id: true, username: true, role: true, nom: true, prenom: true, facilityId: true },
    });
    if (!target) { res.status(404).json({ error: 'Utilisateur non trouvé' }); return; }

    const token = generateToken({ ...target, facilityId: target.facilityId ?? undefined }, false, req.user!.id);

    await logAudit({ userId: req.user!.id, action: 'impersonate', tableName: 'users', recordId: target.id, details: `Admin ${req.user!.username} impersonated ${target.username} (${target.role})` });

    setSessionCookie(res, token);
    res.json({
      ...(wantsBearer(req) ? { token } : {}),
      user: { id: target.id, username: target.username, role: target.role, nom: target.nom, prenom: target.prenom },
      impersonatedBy: { id: req.user!.id, username: req.user!.username },
    });
  } catch (err) { console.error(err); res.status(500).json({ error: 'Erreur serveur' }); }
});

// Stop impersonation
router.post('/stop-impersonate', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { admin_id } = req.body;
    if (!admin_id) { res.status(400).json({ error: 'admin_id requis' }); return; }
    // Only the impersonation session itself may return to the admin who
    // opened it: the token carries that admin's id. Before, any user who had
    // been impersonated in the last 8 hours could get an admin token from
    // their own ordinary session.
    if (req.user!.imp !== Number(admin_id)) {
      console.warn(`[SECURITY] ${req.user!.username} tried to stop an impersonation without an impersonation session (admin_id=${admin_id})`);
      res.status(403).json({ error: 'Aucune session d\'impersonation trouvée' });
      return;
    }

    const eightHoursAgo = new Date(Date.now() - 8 * 60 * 60 * 1000);
    const impersonationCheck = await prisma.auditLog.findFirst({
      where: { userId: Number(admin_id), action: 'impersonate', recordId: req.user!.id, createdAt: { gt: eightHoursAgo } },
      orderBy: { createdAt: 'desc' },
      select: { id: true },
    });
    if (!impersonationCheck) {
      res.status(403).json({ error: 'Aucune session d\'impersonation trouvée' });
      return;
    }

    const admin = await prisma.user.findFirst({
      where: { id: Number(admin_id), role: { in: ['admin', 'super_admin'] } },
      select: { id: true, username: true, role: true, nom: true, prenom: true, facilityId: true },
    });
    if (!admin) { res.status(403).json({ error: 'Utilisateur admin non trouvé' }); return; }

    const token = generateToken({ ...admin, facilityId: admin.facilityId ?? undefined });

    await logAudit({ userId: admin.id, action: 'stop_impersonate' as any, tableName: 'users', recordId: admin.id, details: `Admin ${admin.username} stopped impersonation` });

    if (req.token) await blacklistToken(req.token, 8 * 60 * 60 * 1000);
    setSessionCookie(res, token);
    res.json({ ...(wantsBearer(req) ? { token } : {}), user: { id: admin.id, username: admin.username, role: admin.role, nom: admin.nom, prenom: admin.prenom } });
  } catch (err) { res.status(500).json({ error: 'Erreur serveur' }); }
});

// Change password
router.post('/change-password', authenticate, async (req: AuthRequest, res: Response): Promise<void> => {
  try {
    const { old_password, new_password } = req.body;
    if (!old_password || !new_password) { res.status(400).json({ error: 'Ancien et nouveau mot de passe requis' }); return; }

    const u = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { password: true, facilityId: true } });
    if (!u) { res.status(404).json({ error: 'Utilisateur non trouvé' }); return; }

    const valid = await verifyPassword(u.password, old_password);
    if (!valid) { res.status(401).json({ error: 'Ancien mot de passe incorrect' }); return; }

    const passwordCheck = validatePassword(new_password);
    if (!passwordCheck.valid) { res.status(400).json({ error: passwordCheck.message }); return; }

    if (isCommonPassword(new_password)) {
      res.status(400).json({ error: 'Ce mot de passe est trop courant, choisissez-en un plus sûr' });
      return;
    }

    const hashed = await argon2.hash(new_password, ARGON2_OPTIONS);
    await prisma.user.update({ where: { id: req.user!.id }, data: { password: hashed, must_change_password: false } });

    await invalidateUserSessions(req.user!.id);
    if (req.token) await blacklistToken(req.token, 8 * 60 * 60 * 1000);

    await logAudit({ userId: req.user!.id, action: 'password_change', tableName: 'users', recordId: req.user!.id });

    // Preserve the facility scope in the re-issued token: dropping it here
    // silently unscoped the user (patients created without facility_id and
    // invisible to facility-filtered lists) after every password change.
    const newToken = generateToken({ id: req.user!.id, username: req.user!.username, role: req.user!.role, facilityId: u.facilityId ?? undefined });
    setSessionCookie(res, newToken);
    res.json({ message: 'Mot de passe modifié', ...(wantsBearer(req) ? { token: newToken } : {}) });
  } catch (err) { res.status(500).json({ error: 'Erreur serveur' }); }
});

export default router;
