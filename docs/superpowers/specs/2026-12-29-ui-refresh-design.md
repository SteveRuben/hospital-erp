# UI/UX refresh: design

*2026-12-29. Approved in conversation ("sounds right, run with it").*

## Intent

Make Hospital ERP look modern and trustworthy, for the pilot hospital's staff
and for demos to the next hospital, without putting the pilot's daily work at
risk. This is part of Bet A (docs/STRATEGIE_PRODUIT_2027_Q1.md):
**appearance and layout only, no change in behaviour.**

## Goals
- Keep the existing Carbon-inspired system, cleaned up and warmer: slightly
  rounder corners, softer surfaces, a clearer type hierarchy.
- Status colours readable at a glance (urgent / waiting / in progress /
  paid / cancelled), the same everywhere.
- Every page follows the hospital's chosen theme. That means replacing
  hard-coded inline colours and sizes with shared classes and tokens.
- Works well on slow or patchy connections: the font is served by the app
  itself, not fetched from Google Fonts.
- Before/after screenshots for each workflow, shown to the user before
  moving on to the next one.

## Non-goals
- No new features, no changed flows, no changed API calls, no copy rewrites
  beyond fixing obvious layout labels.
- No new UI framework (MUI, Tailwind, a component library).
- Not all 58 pages at once.

## Anti-goals (failure even if it "works")
- Any pilot workflow breaks or behaves differently.
- A page becomes harder to read on a cheap Android phone or an old office
  monitor (contrast, tap targets, text size).
- The six hospital themes stop working, or only colour part of a page.
- Pages become heavier or slower to load.

## Constraints
- React 18 + Vite, a single global stylesheet (`src/index.css`, about 500
  lines, `--cds-*` tokens), Bootstrap Icons (`bi` classes), IBM Plex Sans.
- 1,106 inline `style={{…}}` objects across pages; the worst offenders are
  Rapports, PatientDetail, ListesReference, Portail, Configuration and
  Securite.
- Language (fr/en/es/pt) and currency (XAF, XOF, EUR, USD…) are per-hospital
  settings: layouts must not assume French text lengths or XAF formatting,
  and the refresh must not hard-code either.
- No frontend tests apart from the Vitest scaffold; the Playwright suite takes
  screenshots only (`e2e/screenshots.spec.ts`).
- Mobile navigation (drawer, scrollable tables) shipped in June and must keep
  working.

## Approaches considered
1. **Evolve the existing Carbon CSS (chosen).** Refine tokens and add utility
   and status classes in `index.css`, then migrate inline styles page by page.
   Smallest risk, keeps the themes, no new dependencies. Trade-off: it stays a
   hand-rolled system.
2. **Adopt a component library or Tailwind.** Faster to look modern, but every
   page gets rewritten, the themes have to be rebuilt, the bundle grows, and
   regression risk is high. Rejected: it works against Bet A.
3. **Visual-only reskin (tokens only, leave the inline styles).** Cheapest,
   but hard-coded colours still ignore the theme and pages stay inconsistent.
   Rejected: it misses the goal of every page following the theme.

## Decisions
- **Foundation pass first:**
  - refined tokens (radius, elevation, spacing scale, type scale, status
    palette);
  - self-hosted IBM Plex Sans (woff2, Latin subset, weights 400/500/600) with
    `font-display: swap`;
  - utility classes covering the common inline patterns (text sizes, muted
    text, alignment, spacing);
  - status badge classes;
  - a polished shell (header, sidebar, page header, cards, tables, forms,
    buttons).
- **Then one workflow per pass**, in Bet A's order:
  1. Reception: Login, Dashboard, Patients, PatientForm, PatientDetail,
     FileAttente, Parcours.
  2. Consultation: Consultations, ConsultationForm, RendezVous.
  3. Lab: Laboratoire, ExamenForm.
  4. Cash desk / pharmacy: Facturation, FactureForm, Finances, Pharmacie.
  5. The remaining pages.
- **For each pass:** before/after screenshots against a local build,
  typecheck, build, the existing tests, and a click-through of the workflow.
  Commit after each pass.
- The six themes keep their names and keys. The token refinements apply to
  all six.

## Left to the builder
- Exact token values, within these rules: WCAG AA contrast for text, tap
  targets of at least 40px on mobile, base text size of 14px or more.
- Which inline styles become utilities and which become component classes.
- Screenshot tooling details, using the existing Playwright spec against a
  local backend and a seeded local database.
