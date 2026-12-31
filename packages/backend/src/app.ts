/**
 * Express app construction.
 *
 * Lives separately from index.ts so tests (supertest) can import the app
 * without triggering `initDB()` or `app.listen()`. index.ts is now the
 * thin process entry point that boots the DB and starts listening.
 */

// Must stay first: fixes the process time zone before any date is built.
import './config/timezone.js';
import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import dotenv from 'dotenv';
import path from 'path';
import fs from 'fs';
import { HOSPITAL_TZ, hospitalToday } from './config/timezone.js';
import { loadPublicProfile } from './services/public-profile.js';
import { nextOpenSlot } from './services/portal-availability.js';
import { PUBLIC_PATHS, renderPublicHtml, robotsTxt, sitemapXml, llmsTxt } from './services/seo.js';
import { fileURLToPath } from 'url';
import { enforceHttps, sanitizeInput, globalRateLimit, authRateLimit, validateContentType, errorHandler } from './middleware/security.js';
import { runWithRequestContext } from './services/request-context.js';
import { httpMetrics } from './middleware/http-metrics.js';
import { getSessionStoreStatus } from './services/session.js';
import { prisma } from './config/db.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../.env') });

import authRoutes from './routes/auth.js';
import patientsRoutes from './routes/patients.js';
import patientAttributionsRoutes from './routes/patient-attributions.js';
import paymentsRoutes from './routes/payments.js';
import medecinsRoutes from './routes/medecins.js';
import medecinAgendaRoutes from './routes/medecin-agenda.js';
import servicesRoutes from './routes/services.js';
import consultationsRoutes from './routes/consultations.js';
import financesRoutes from './routes/finances.js';
import laboratoireRoutes from './routes/laboratoire.js';
import dashboardRoutes from './routes/dashboard.js';
import rendezvousRoutes from './routes/rendezvous.js';
import vitauxRoutes from './routes/vitaux.js';
import allergiesRoutes from './routes/allergies.js';
import pathologiesRoutes from './routes/pathologies.js';
import prescriptionsRoutes from './routes/prescriptions.js';
import ordonnancesRoutes from './routes/ordonnances.js';
import vaccinationsRoutes from './routes/vaccinations.js';
import notesRoutes from './routes/notes.js';
import alertesRoutes from './routes/alertes.js';
import visitesRoutes from './routes/visites.js';
import fileAttenteRoutes from './routes/file-attente.js';
import listesPatientsRoutes from './routes/listes-patients.js';
import litsRoutes from './routes/lits.js';
import programmesRoutes from './routes/programmes.js';
import facturationRoutes from './routes/facturation.js';
import notificationsRoutes from './routes/notifications.js';
import printRoutes from './routes/print.js';
import importRoutes from './routes/import.js';
import habilitationsRoutes from './routes/habilitations.js';
import exportRoutes from './routes/export.js';
import portailRoutes from './routes/portail.js';
import imagerieRoutes from './routes/imagerie.js';
import conceptsRoutes from './routes/concepts.js';
import encountersRoutes from './routes/encounters.js';
import ordersRoutes from './routes/orders.js';
import pharmacieRoutes from './routes/pharmacie.js';
import patientMergeRoutes from './routes/patient-merge.js';
import reportsRoutes from './routes/reports.js';
import planningRoutes from './routes/planning.js';
import settingsRoutes from './routes/settings.js';
import referenceListsRoutes from './routes/reference-lists.js';
import adminRoutes from './routes/admin.js';
import inboxRoutes from './routes/inbox.js';
import chatRoutes from './routes/chat.js';
import facilityRoutes from './routes/facilities.js';
import fhirRoutes from './routes/fhir.js';
import { snakeAliases } from './middleware/snake-aliases.js';
import formulairesRoutes from './routes/formulaires.js';
import parcoursRoutes from './routes/parcours.js';

const app = express();

// Trust Railway reverse proxy
app.set('trust proxy', 1);

// Request context (AsyncLocalStorage): makes client IP + route available to
// services/audit.ts for every audit entry without threading `req` through
// 80+ call sites. Must run before every other middleware/route so the store
// is live for the whole request lifecycle.
app.use((req, res, next) => {
  runWithRequestContext({ ip: req.ip, method: req.method, route: req.originalUrl }, next);
});

// Monitoring: 5xx / slow-request logging + rolling counters (Bet A).
app.use(httpMetrics);

// OWASP A05 - CORS (must be BEFORE helmet)
const allowedOrigins = (process.env.FRONTEND_URL || 'http://localhost:3000').split(',').map(s => s.trim());
// OWASP A04: auth runs through Authorization: Bearer (localStorage), not cookies.
// credentials:false removes a latent CSRF surface if a future feature adds a cookie.
app.use(cors({
  origin: (origin, callback) => {
    if (!origin || allowedOrigins.includes(origin)) {
      callback(null, true);
    } else {
      callback(null, false);
    }
  },
  methods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
  allowedHeaders: ['Content-Type', 'Authorization', 'X-Requested-With', 'X-Auth-Mode', 'X-Facility-Id'],
  credentials: false,
  maxAge: 86400,
}));

// OWASP A05 - Security headers (after CORS)
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      // No 'unsafe-inline' for scripts — protects PHI in localStorage (JWT) from
      // XSS exfiltration. Frontend must keep all <script> tags external (see
      // packages/frontend/public/sw-register.js as the pattern).
      scriptSrc: ["'self'"],
      // 'unsafe-inline' stays on styles because React + Bootstrap rely heavily
      // on style attributes; CSS injection is not a JWT-exfiltration vector.
      // Fonts, icons and Bootstrap are bundled (UI refresh 2026-12): no CDN origin.
      styleSrc: ["'self'", "'unsafe-inline'"],
      fontSrc: ["'self'"],
      imgSrc: ["'self'", "data:", "blob:"],
      // 'self' covers same-origin ws/wss upgrades (Socket.IO on Railway serves
      // the frontend itself); wss: explicitly allows cross-origin realtime if
      // FRONTEND_URL/VITE_API_URL ever splits from the API host.
      connectSrc: ["'self'", "wss:"],
      frameSrc: ["'none'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
    },
  },
  hsts: { maxAge: 31536000, includeSubDomains: true },
  noSniff: true,
  referrerPolicy: { policy: 'strict-origin-when-cross-origin' },
}));

// OWASP A02 - Enforce HTTPS in production
app.use(enforceHttps);

// OWASP A04 - Rate limiting global
app.use(globalRateLimit);

// Body parsing with size limit (OWASP A08)
// rawBody is kept for webhook signature checks (the body is sanitised below,
// so a signature must be computed over the bytes as received).
app.use(express.json({ limit: '1mb', verify: (req, _res, buf) => { (req as unknown as { rawBody?: Buffer }).rawBody = buf; } }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));

// OWASP A03 - Input sanitization
app.use(sanitizeInput);

// OWASP A08 - Content-Type validation
app.use(validateContentType);

// Disable X-Powered-By
app.disable('x-powered-by');

// Rate limit on auth routes (brute force protection)
// Every /api JSON response also carries snake_case field names (see middleware).
app.use('/api', snakeAliases);
app.use('/api/auth/login', authRateLimit);

app.use('/api/auth', authRoutes);
app.use('/api/patients', patientsRoutes);
app.use('/api/patient-attributions', patientAttributionsRoutes);
app.use('/api/payments', paymentsRoutes);
app.use('/api/medecins', medecinsRoutes);
app.use('/api/medecin-agenda', medecinAgendaRoutes);
app.use('/api/services', servicesRoutes);
app.use('/api/consultations', consultationsRoutes);
app.use('/api/finances', financesRoutes);
app.use('/api/laboratoire', laboratoireRoutes);
app.use('/api/dashboard', dashboardRoutes);
app.use('/api/rendezvous', rendezvousRoutes);
app.use('/api/vitaux', vitauxRoutes);
app.use('/api/allergies', allergiesRoutes);
app.use('/api/pathologies', pathologiesRoutes);
app.use('/api/prescriptions', prescriptionsRoutes);
app.use('/api/ordonnances', ordonnancesRoutes);
app.use('/api/vaccinations', vaccinationsRoutes);
app.use('/api/notes', notesRoutes);
app.use('/api/alertes', alertesRoutes);
app.use('/api/visites', visitesRoutes);
app.use('/api/file-attente', fileAttenteRoutes);
app.use('/api/listes-patients', listesPatientsRoutes);
app.use('/api/lits', litsRoutes);
app.use('/api/programmes', programmesRoutes);
app.use('/api/facturation', facturationRoutes);
app.use('/api/notifications', notificationsRoutes);
app.use('/api/print', printRoutes);
app.use('/api/import', importRoutes);
app.use('/api/habilitations', habilitationsRoutes);
app.use('/api/export', exportRoutes);
app.use('/api/portail', portailRoutes);
app.use('/api/imagerie', imagerieRoutes);
app.use('/api/concepts', conceptsRoutes);
app.use('/api/encounters', encountersRoutes);
app.use('/api/orders', ordersRoutes);
app.use('/api/pharmacie', pharmacieRoutes);
app.use('/api/patients', patientMergeRoutes);
app.use('/api/reports', reportsRoutes);
app.use('/api/planning', planningRoutes);
app.use('/api/settings', settingsRoutes);
app.use('/api/reference-lists', referenceListsRoutes);
app.use('/api/admin', adminRoutes);
app.use('/api/inbox', inboxRoutes);
app.use('/api/chat', chatRoutes);
app.use('/api/facilities', facilityRoutes);
// FHIR R4 facade — mounted at /fhir (not /api/fhir) so the URLs match the
// FHIR convention and external clients can use them as base URLs directly.
app.use('/fhir', fhirRoutes);
app.use('/api/formulaires', formulairesRoutes);
app.use('/api/parcours', parcoursRoutes);

// Only the establishment logo is public (login page, printouts). Imaging
// files and lab attachments are patient data: they used to be served here
// with no login, behind guessable names, and now go through
// /api/imagerie/:id/contenu and /api/laboratoire/:id/fichiers/:fid/contenu,
// which check that the user may see the patient.
app.use('/uploads/branding', express.static(path.resolve(__dirname, '../uploads/branding')));

// Health check for Railway's deploy healthcheck and external uptime
// monitors. Public and unauthenticated, so it only reports coarse state:
// 200 when the database answers, 503 otherwise. A degraded session store
// (Redis configured but unreachable) is reported but stays 200, because
// requests keep working on the in-memory fallback.
const HEALTH_DB_TIMEOUT_MS = 2000;
app.get('/api/health', async (_req, res) => {
  let database: 'ok' | 'down' = 'ok';
  let timer: NodeJS.Timeout | undefined;
  try {
    await Promise.race([
      prisma.$queryRaw`SELECT 1`,
      new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('timeout')), HEALTH_DB_TIMEOUT_MS);
      }),
    ]);
  } catch {
    database = 'down';
  } finally {
    if (timer) clearTimeout(timer);
  }
  const sessions = getSessionStoreStatus();
  const healthy = database === 'ok';
  res.status(healthy ? 200 : 503).json({
    status: healthy ? (sessions.degraded ? 'degraded' : 'ok') : 'down',
    database,
    sessionStore: sessions.degraded ? 'degraded' : sessions.store,
    uptimeSeconds: Math.round(process.uptime()),
    version: process.env.RAILWAY_GIT_COMMIT_SHA?.slice(0, 7) || null,
    timestamp: new Date().toISOString(),
  });
});

// Serve frontend static files in production
const frontendPath = path.resolve(__dirname, '../../frontend/dist');

// What search engines and AI agents read (services/seo.ts).
const publicBase = (req: express.Request): string => {
  const configured = (process.env.PUBLIC_URL || process.env.FRONTEND_URL || '').split(',')[0].trim().replace(/\/+$/, '');
  return configured || `${req.protocol}://${req.get('host')}`;
};
const seoInputs = async () => {
  const [profile, next] = await Promise.all([loadPublicProfile(), nextOpenSlot().catch(() => null)]);
  return { profile, next };
};
app.get('/robots.txt', (req, res) => { res.type('text/plain').send(robotsTxt(publicBase(req))); });
app.get('/sitemap.xml', (req, res) => { res.type('application/xml').send(sitemapXml(publicBase(req), hospitalToday())); });
app.get('/llms.txt', async (req, res) => {
  try {
    const { profile, next } = await seoInputs();
    res.set('Cache-Control', 'public, max-age=300').type('text/plain; charset=utf-8').send(llmsTxt(publicBase(req), profile, next, HOSPITAL_TZ));
  } catch { res.status(503).type('text/plain').send('Indisponible'); }
});

// The page shell, read once. Tests and dev runs without a build get a minimal one.
let shell: string | null = null;
const pageShell = (): string => {
  if (shell) return shell;
  try { shell = fs.readFileSync(path.join(frontendPath, 'index.html'), 'utf-8'); }
  catch { return '<!DOCTYPE html><html lang="fr"><head><meta charset="UTF-8"><title>Hospital ERP</title></head><body><div id="root"></div></body></html>'; }
  return shell;
};

// index: false — "/" must reach the handler below, not the bare shell.
app.use(express.static(frontendPath, { index: false }));

// SPA fallback — all non-API, non-asset routes serve index.html
app.get('*', (req, res) => {
  // An unknown API route or patient file must not answer 200 with the app page.
  if (req.path.startsWith('/api/') || req.path.startsWith('/uploads/')) {
    res.status(404).json({ error: 'Not found' });
    return;
  }
  if (req.path.startsWith('/assets/') || req.path.match(/\.(js|css|map|png|jpg|svg|ico|woff|woff2|ttf)$/)) {
    res.status(404).end();
    return;
  }
  if ((PUBLIC_PATHS as readonly string[]).includes(req.path)) {
    seoInputs()
      .then(({ profile, next }) => {
        res.set('Cache-Control', 'no-cache').type('html').send(renderPublicHtml(pageShell(), req.path, publicBase(req), profile, next));
      })
      .catch(() => { res.type('html').send(pageShell()); });
    return;
  }
  // Staff app, sign-in and the rest: never in search results.
  res.set('X-Robots-Tag', 'noindex, nofollow').type('html').send(pageShell());
});

// Global error handler (catches unhandled errors from asyncHandler)
app.use(errorHandler);

export default app;
