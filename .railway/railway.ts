import { defineRailway, github, preserve, project, service } from "railway/iac";

// Railway Infrastructure as Code for the hospital-erp app service
// (replaces railway.json, which Railway stopped honouring on 2026-12-01).
//
// SAFETY: this file is declarative. Whatever it does not declare, Railway
// treats as "remove". So:
//   - every app variable is listed in `env` with preserve(): the value stays
//     whatever is set in the Railway dashboard, and IaC never sees it.
//     (`variables: { managed: false }` / `ignore` are NOT honoured for a
//     per-service `partial` file — verified with `railway config plan`
//     2026-12-29: it still planned to delete all 12 variables.)
//     An unlisted variable gets DELETED on apply. Losing PHI_ENCRYPTION_KEY
//     makes encrypted patient fields unrecoverable.
//   - source, build and sleepApplication mirror the live settings, so a plan
//     only changes what we mean to change.
// Always run `railway config plan` and check "0 to destroy" before
// `railway config apply`.

// Per-service file: only the hospital-erp service is managed here; the
// Postgres service is left alone.
export const partial = "hospital-erp";

export default defineRailway(() => {
  const hospital_erp = service("hospital-erp", {
    // Values live in the Railway dashboard; preserve() keeps whatever is
    // there. ADD EVERY NEW VARIABLE HERE before running `railway config
    // apply`, or the plan will delete it.
    env: {
      DATABASE_URL: preserve(),
      DB_POOL_MAX: preserve(),
      JWT_SECRET: preserve(),
      NODE_ENV: preserve(),
      PHI_ENCRYPTION_KEY: preserve(),
      PORT: preserve(),
      REMITA_API_ID: preserve(),
      REMITA_API_KEY: preserve(),
      REMITA_API_URL: preserve(),
      REMITA_PASSWORD: preserve(),
      REMITA_USERNAME: preserve(),
      REMITA_WEBHOOK_URL: preserve(),
      REDIS_URL: preserve(),
    },
    source: github("SteveRuben/hospital-erp", { branch: "master" }),
    build: {
      builder: "RAILPACK",
      buildCommand:
        "npm install --include=dev && npm install @rollup/rollup-linux-x64-gnu --no-save && npm run build",
    },
    deploy: {
      // A deploy only goes live once /api/health answers 200 (DB reachable),
      // so a build that crashes on boot no longer replaces a working one.
      healthcheckPath: "/api/health",
      healthcheckTimeout: 300,
      // Restart policy: Railway default (ON_FAILURE, 10 retries). Declaring it
      // explicitly is not persisted and leaves a permanent diff in the plan.
      // Live setting at migration time (App Sleeping on). See TODO in
      // docs/STRATEGIE_PRODUIT_2027_Q1.md before changing it.
      sleepApplication: true,
    },
  });
  return project("hopital-erp", {
    resources: [hospital_erp],
  });
});
