# UI refresh: foundation and reception pass implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A refined, theme-consistent visual foundation, plus the reception workflow pages migrated onto it, with no behaviour change.

**Architecture:** Evolve the existing Carbon-style global stylesheet (`packages/frontend/src/index.css`, `--cds-*` tokens): add tokens, utility classes and status classes there. Then replace hard-coded inline styles on the reception pages with those classes. Guard tests (Vitest, reading source files) lock in contrast, the self-hosted font and the absence of hard-coded styles. Playwright takes before/after screenshots.

**Tech Stack:** React 18, Vite 5, Vitest + jsdom + RTL, Playwright (installed at the repo root), `@fontsource/ibm-plex-sans` 6.x (new, the only new dependency).

**Spec:** `docs/superpowers/specs/2026-12-29-ui-refresh-design.md`

## Global constraints
- Appearance and layout only: no change to flows, API calls, routes, state or copy.
- No UI framework or component library. The only new dependency is `@fontsource/ibm-plex-sans`.
- WCAG AA: text contrast of at least 4.5:1 (body and button text), on every theme.
- Tap targets of at least 40px on mobile (`max-width: 768px`). Base text 14px (`0.875rem`) or larger.
- The six theme keys stay the same: `cds-blue`, `medical-green`, `royal-purple`, `coral`, `teal`, `slate`.
- The mobile drawer navigation and scrollable tables (June 2026) keep working.
- Language (fr/en/es/pt) and currency are per-hospital settings. Never hard-code French copy or "XAF". Layouts must hold the longest locale label and any currency format (for example "1 250 000 FCFA" or "€1,250,000.00").
- Commit after each task. No Claude attribution in commit messages.

## Review focus
1. **A hospital using the `coral` or `teal` theme.** Button text must still pass 4.5:1. Today it fails (about 3.3:1). Task 2's contrast test covers all six themes.
2. **Phone-width screens (375px).** No horizontal page scroll, only inside tables. Header and sidebar tap targets of 40px or more. Task 1 captures a 375×812 viewport for every page.
3. **Offline or slow network.** Text renders in Plex with no request to fonts.googleapis.com. The Task 1 spec asserts no request goes to that host.
4. **Long names, long locale labels and wide currency amounts** (a hyphenated surname, Portuguese/Spanish labels, "1 250 000 FCFA"). They must wrap and not overflow cards or table cells. Task 1 seeds a long-named patient and captures the pages a second time with the UI locale set to `pt`.
5. **Dynamic inline styles** (computed widths, progress bars). These must stay; the style guard allows only computed values. Task 4's guard test pins this with an allowed case.

---

### Task 1: Screenshot harness and "before" baseline

**Files:**
- Create: `e2e/ui-refresh.spec.ts`
- Modify: `.gitignore` (add `test-results/ui-refresh/`)

**Interfaces:**
- Produces: `UI_SHOTS=before|after npx playwright test e2e/ui-refresh.spec.ts`, which writes `test-results/ui-refresh/<UI_SHOTS>/<page>-<desktop|mobile>.png`. Every later task uses it.

- [ ] **Step 1: Write `e2e/ui-refresh.spec.ts`.**
  - Credentials from `E2E_USER`/`E2E_PASS`, with the same `loginAndGo` localStorage pattern as `e2e/screenshots.spec.ts`.
  - Pages: `/login`, `/app/dashboard`, `/app/patients`, `/app/patients/new`, `/app/patients/1`, `/app/file-attente`, `/app/parcours`. Confirm the real paths against `App.tsx` before running.
  - Two viewports: desktop 1440×900 and mobile 375×812, plus a `pt` locale pass on desktop (set the locale the way `LocaleSelector` does). File name: `<page>-desktop-pt.png`.
  - In each test, assert that no request was made to `fonts.googleapis.com` or `fonts.gstatic.com` (`page.on('request')`). This assertion is **expected to fail at baseline**: record it, don't fix it here.
- [ ] **Step 2: Bring up the local stack.**
  - Throwaway PG17 at `D:\Program Files\PostgreSQL\17\bin`, port 54329, database `ui_refresh`.
  - `migrate-bootstrap`, then `prisma migrate deploy`, then backend on port 5000 (`NODE_ENV=development`), then `npm run dev -w packages/frontend` (port 3000).
  - Log in as admin and change the password.
  - Seed one patient through the API: `nom: "Mbarga-Essomba"`, `prenom: "Jean-Baptiste Emmanuel"`.
- [ ] **Step 3: Capture the baseline.** Run `UI_SHOTS=before E2E_USER=admin E2E_PASS=<new> npx playwright test e2e/ui-refresh.spec.ts`. Expected: 21 PNGs in `test-results/ui-refresh/before/`, and the font assertion failing (Google Fonts requested).
- [ ] **Step 4: Commit** `e2e/ui-refresh.spec.ts` and `.gitignore`.

### Task 2: Tokens, status palette and accessible themes

**Files:**
- Modify: `packages/frontend/src/index.css` (`:root` and `[data-theme]` blocks)
- Create: `packages/frontend/src/test/design-tokens.test.ts`

**Interfaces:**
- Produces these CSS custom properties, which every later task uses:
  - `--radius-sm` 4px, `--radius-md` 8px, `--radius-lg` 12px
  - `--elev-1`, `--elev-2` (box-shadows)
  - `--space-1`…`--space-6` (4, 8, 12, 16, 24, 32px)
  - `--text-xs` 0.75rem, `--text-sm` 0.8125rem, `--text-md` 0.875rem, `--text-lg` 1rem, `--text-xl` 1.25rem, `--text-2xl` 1.5rem
  - `--status-{urgent,waiting,progress,done,cancelled}-{bg,fg}`

- [ ] **Step 1: Write `design-tokens.test.ts`.**
  - It reads `index.css` with `fs`, parses hex values per selector, and computes the WCAG relative-luminance contrast ratio.
  - `it('every theme accent carries white button text at >= 4.5:1')`: for each of the 6 `[data-theme]` blocks, `contrast(--cds-interactive, '#ffffff') >= 4.5`.
  - `it('text tokens pass AA on both surfaces')`: `--cds-text-primary` and `--cds-text-secondary` against `--cds-ui-01` and `--cds-ui-background`, each at least 4.5.
  - `it('each status pair passes AA')`: `contrast(--status-X-fg, --status-X-bg) >= 4.5` for all 5 statuses.
  - `it('keeps the six theme keys')`: the set of `data-theme` keys equals the 6 keys listed in Global constraints.
- [ ] **Step 2: Run.** `npm test -w packages/frontend -- design-tokens`. Expected: FAIL for coral and teal (about 3.3:1) and for the status pairs (not defined yet).
- [ ] **Step 3: Edit `index.css`.**
  - Add the tokens listed under Interfaces.
  - Set coral `--cds-interactive: #da1e28` and teal `--cds-interactive: #0072c3`; header colours unchanged.
  - Status palette: urgent red, waiting yellow-on-dark-text, progress blue, done green, cancelled grey. Pick values that pass Step 1.
- [ ] **Step 4: Run.** Same command. Expected: PASS. `npm run build -w packages/frontend` also passes.
- [ ] **Step 5: Commit.**

### Task 3: Self-hosted font

**Files:**
- Modify: `packages/frontend/package.json`, `packages/frontend/src/main.tsx`, `packages/frontend/src/index.css` (line 1)
- Modify: `packages/frontend/src/test/design-tokens.test.ts`

- [ ] **Step 1: Add the failing test** `it('loads no font from Google')`. It asserts that `index.css` and `index.html` contain neither `fonts.googleapis.com` nor `fonts.gstatic.com`.
- [ ] **Step 2: Run it.** Expected: FAIL (the `@import` on line 1).
- [ ] **Step 3: Switch to the self-hosted font.**
  - `npm i -w packages/frontend @fontsource/ibm-plex-sans@^6`.
  - Import `@fontsource/ibm-plex-sans/latin-400.css`, `latin-500.css` and `latin-600.css` in `main.tsx`.
  - Delete the Google `@import`.
  - Change any `font-weight: 700` in `index.css` to 600; weight 700 is no longer loaded.
- [ ] **Step 4: Run the test and the build.** Expected: PASS. The `dist/assets` folder contains `ibm-plex-sans-latin-*.woff2`.
- [ ] **Step 5: Commit.**

### Task 4: Utility classes, `StatusBadge` and the style guard

**Files:**
- Modify: `packages/frontend/src/index.css`
- Create: `packages/frontend/src/components/StatusBadge.tsx`, `packages/frontend/src/test/StatusBadge.test.tsx`, `packages/frontend/src/test/style-guard.test.ts`

**Interfaces:**
- Produces:
  - Utility classes: `.text-xs/.text-sm/.text-md/.text-lg/.text-xl`, `.text-right/.text-center`, `.text-danger/.text-success/.text-warning`, `.mt-0…mt-4`, `.mb-0…mb-4` (keep the existing `mb-2`), `.p-0…p-4`, `.gap-2/.gap-3`, `.d-block/.d-grid`, `.w-100`, `.flex-wrap`, `.align-center`, `.justify-between`. Add only what the reception pages need; check that names don't collide with existing classes (`d-flex`, `gap-1`, `fw-600`, `text-muted`).
  - `export function StatusBadge(props: { tone: 'urgent'|'waiting'|'progress'|'done'|'cancelled'; children: React.ReactNode }): JSX.Element`. It renders `<span class="status-badge status-<tone>">`.
  - `MIGRATED_PAGES: string[]` in `style-guard.test.ts`, which Task 6 extends.
- [ ] **Step 1: Write `StatusBadge.test.tsx`.** `render(<StatusBadge tone="urgent">Urgent</StatusBadge>)`, then expect the element with text "Urgent" to have the classes `status-badge` and `status-urgent`.
- [ ] **Step 2: Write `style-guard.test.ts`.**
  - For each file in `MIGRATED_PAGES` (empty at first), fail on any `style={{…}}` whose literal contains a hex colour (`/#[0-9a-fA-F]{3,8}\b/`), `fontSize:` with a string literal, or `padding`/`margin` with a string literal.
  - Include a self-test: the fixture string `style={{ width: \`${pct}%\` }}` must be allowed, and `style={{ color: '#525252' }}` must be rejected.
- [ ] **Step 3: Run both.** Expected: StatusBadge FAILS (module missing); the guard passes with an empty list.
- [ ] **Step 4: Implement `StatusBadge` and the `.status-badge` / `.status-*` classes** using the Task 2 tokens. Pill shape: `--radius-lg`, `--text-xs`, weight 600.
- [ ] **Step 5: Run `npm test -w packages/frontend`.** Expected: PASS. Then commit.

### Task 5: Shell polish (CSS only)

**Files:**
- Modify: `packages/frontend/src/index.css` (`.header`, `.sidebar*`, `.main-content`, `.breadcrumb`, `.page-header/.page-title`, `.tile/.stat-tile`, `.data-table`, `.form-*`, `.btn-*`, `.modal-*`, `.tag*`)

- [ ] **Step 1: Restyle with the Task 2 tokens.**
  - Rounded corners on cards, inputs, buttons and modals (`--radius-md`); `--elev-1` on tiles.
  - Clearer page title (`--text-2xl`, weight 600); table header weight 600 on a `--cds-ui-01` background.
  - Visible focus rings: 2px `--cds-interactive` outline with offset.
  - Under `@media (max-width: 768px)`: `.btn-*`, `.nav-link`, `.menu-toggle`, `.form-input` and `.form-select` get `min-height: 40px`.
  - No selector renames, no JSX changes.
- [ ] **Step 2: Verify.** Build passes, then run `UI_SHOTS=after` (Task 1).
  - Compare with `before`: every page renders, nothing overlaps, the mobile drawer still opens (open it by hand at 375px), tables still scroll horizontally.
  - Switch the theme to coral and to teal in Configuration > Identité visuelle and check the header and buttons.
- [ ] **Step 3: Commit.**

### Task 6: Migrate the reception pages

**Files:**
- Modify: `packages/frontend/src/pages/{Login,Dashboard,Patients,PatientForm,PatientDetail,FileAttente,Parcours}.tsx` and `packages/frontend/src/components/Layout.tsx`
- Modify: `packages/frontend/src/test/style-guard.test.ts`

- [ ] **Step 1: Add the 8 files to `MIGRATED_PAGES`.**
- [ ] **Step 2: Run the guard.** Expected: FAIL, listing each offending inline style. PatientDetail alone has about 57.
- [ ] **Step 3: Replace each flagged inline style** with Task 4 utility classes or a page-scoped class in `index.css` (prefix `.pd-` for PatientDetail, `.fa-` for FileAttente, and so on).
  - Where a page shows a statut (file d'attente, parcours, urgent priority), render `StatusBadge`. Map from the existing statut values without changing any value or logic.
  - Keep computed styles.
  - Change no handler, effect, state or JSX structure beyond `className`/`style`.
- [ ] **Step 4: Run the checks.** `npm test -w packages/frontend`, then `npm run typecheck -w packages/frontend`, then `npm run build -w packages/frontend`. Expected: all PASS.
- [ ] **Step 5: Run `UI_SHOTS=after`.** Expected: 21 PNGs and the font assertion now PASSING.
- [ ] **Step 6: Click through the reception workflow by hand on desktop and at 375px.** Log in, open the dashboard, search for a patient, create one, open its record (all tabs), add it to the queue, move it in the parcours Kanban. Expected: same behaviour as before, and no console errors.
- [ ] **Step 7: Commit.** Then hand the `before/` vs `after/` screenshots to the user before starting the consultation pass.
