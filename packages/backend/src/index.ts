/**
 * Process entry point. App construction is in app.ts so tests can import
 * the express instance without triggering initDB or listen.
 *
 * We create the HTTP server explicitly (instead of letting Express manage
 * it) so Socket.IO can attach to the same port. This keeps the deployment
 * a single Node process — no separate websocket service to manage.
 */

// Must stay first: fixes the process time zone before any date is built.
import { HOSPITAL_TZ } from './config/timezone.js';
import http from 'http';
import app from './app.js';
import initDB from './config/init.js';
import { attachRealtime } from './services/realtime.js';
import { scheduleRetention } from './services/retention.js';
import { scheduleAuditVerify } from './services/audit-verify-scheduler.js';
import { scheduleMouvementIntegrityCheck } from './services/mouvement-integrity.js';

const PORT = process.env.PORT || 5000;

// Monitoring (Bet A): leave a searchable trace for every crash and restart.
// `[PROCESS]` lines in Railway logs mark exactly when and why the process
// went down, which is what explains "kicked out" reports after the fact.
process.on('unhandledRejection', (reason) => {
  console.error('[PROCESS] unhandledRejection:', reason instanceof Error ? reason.stack : reason);
});
process.on('uncaughtException', (err) => {
  console.error('[PROCESS] uncaughtException — exiting:', err.stack || err.message);
  process.exit(1);
});
process.on('SIGTERM', () => {
  console.log('[PROCESS] SIGTERM received (deploy or platform restart) — exiting');
  process.exit(0);
});
console.log(`[PROCESS] starting pid=${process.pid} tz=${HOSPITAL_TZ} version=${process.env.RAILWAY_GIT_COMMIT_SHA?.slice(0, 7) || 'local'}`);

const start = async () => {
  try {
    await initDB();
    const server = http.createServer(app);
    attachRealtime(server);
    scheduleRetention();
    scheduleAuditVerify();
    scheduleMouvementIntegrityCheck();
    server.listen(PORT, () => {
      console.log(`Server running on port ${PORT}`);
    });
  } catch (err) {
    console.error('Failed to start server:', err);
    process.exit(1);
  }
};

start();
