# Product strategy — Q1 2027

*Produced 2026-12-29 in a Leeward `/strategy` session (Standard depth). This
records the discussion and the decisions taken in it. Items marked
**proposed** are not yet decided.*

## Decisions recorded in this session

| # | Decision | Source | Date |
|---|---|---|---|
| D1 | Product stage: **1 live pilot hospital** | Product owner, answer in session | 2026-12-29 |
| D2 | Biggest current challenge: **reliability in production** | Product owner, answer in session | 2026-12-29 |
| D3 | **Start Bet A**, beginning with Redis-backed sessions and production monitoring | Product owner instruction | 2026-12-29 |
| D4 | **Reverse the boundaries**: develop FHIR, the form builder, the patient portal, care programmes, DICOM imaging, i18n beyond French and live mobile money integration. Queued after the Redis + monitoring work. | Product owner, answer in session ("Reverse: build them now") | 2026-12-29 |

D4 overrides section 4 of the draft strategy below. The original boundary
text is kept for the record; see "Consequences of D4" for what changes.

## 1. Product vision

> **For** directors of private and faith-based hospitals in Central Africa, who
> run patients, cash and pharmacy on paper, Excel and WhatsApp and lose revenue
> and records in the gaps,
> **Hospital ERP** will give them one trustworthy daily record of every
> patient, every franc and every box of medicine.
> **Unlike** spreadsheets, or open-source EMRs that need an NGO to deploy,
> **our product** is French-first, XAF-native, ready out of the box, secure,
> and doesn't lose your work.

Positioning moves from "safe by default" (May 2026) to **"trustworthy by
default": secure *and* reliable.** The May security work is done. What hurts
the pilot now is reliability.

## 2. Strategic context

**Current state (findings from the repo, 2026-12-29)**
- **Stage:** MVP, 1 live pilot (D1).
- **Biggest recent win:** the finance module. Cash withdrawals, cash register
  closing and printable vouchers (2026-10-31), after the September
  multi-hospital scoping and cashier bridge.
- **Biggest challenge:** production reliability (D2).
  - 35 of the 89 commits since 2026-05-17 (39%) are fixes, several of them for
    production 500 errors.
  - A pilot user reported being thrown out of patient registration. The root
    cause was a boot crash in `init.ts`, fixed 2026-09-05.
  - A recurring camelCase/snake_case DTO bug class shows up as blank fields
    and "Invalid Date".
  - `init.ts` still runs DDL on every boot.
- **Scope:** 49 route files, against a target of about 33 after the May 2026
  cuts. FHIR, form builder, Remita, multi-site `facilities` and `portail` came
  back.
- **Tests:** 11 backend suites. The frontend has none, and e2e takes
  screenshots only.
- **Usage and uptime metrics:** none. `[TBD, requires: production monitoring]`.
  Started in this session; see Bet A progress.

**Market context (hypotheses, not researched)**
- **Competition:** the real alternative is Excel + WhatsApp. Pressure from
  other software is low, but going back to paper costs the hospital nothing.
- **Payments:** mobile money (Orange Money, MTN MoMo) is the default in the
  region.

**Customer context**
- **Buyer:** the hospital director/owner. Daily users are reception, the
  cashier, pharmacy and doctors.
- **Core job:** "know every evening that today's patients, cash and stock add up."
- **Satisfaction:** `[TBD, requires: structured interview with the pilot]`.

## 3. Strategic bets

### Bet A — Pilot-grade core workflow (Major, this quarter) — **STARTED**
- **Thesis:** we believe making the core workflow (reception → consultation →
  lab → cash desk/pharmacy → day-end closing) survive a whole working day
  without kick-outs or 500 errors will lead the pilot to run fully on the
  system, with no paper fallback. The one customer complaint we have and 39%
  of recent engineering work are both reliability problems.
- **What would have to be true:**
  1. Reliability, not missing features, is what limits use.
  2. A few root causes (DDL on boot, the DTO casing mismatch, fixes deployed
     without regression tests) explain most incidents.
- **Work:**
  - [x] Redis-backed sessions
  - [x] uptime + 5xx monitoring
  - [ ] external uptime monitor
  - [x] retire the DDL in `init.ts` (2026-12-29: parity migration `20261229000000_init_ts_parity`, `init.ts` is seed-only; verified on a local PG17)
  - [ ] behavioral Playwright test of the core workflow, gating deploys
  - [ ] one shared DTO casing layer
  - [ ] backup restore drill
- **Success metric:** zero user-reported kick-outs and core-endpoint 5xx
  rate under 0.5% (proposed) for 4 consecutive weeks.
- **Kill criteria:** incidents fall below target but within 6 weeks pilot
  usage doesn't rise and paper doesn't go away. Reliability was not the
  constraint: stop hardening and study adoption instead.

### Bet B — Cash control is the wedge to a paid pilot (Moderate, this quarter)
- **Thesis:** we believe a director who reviews a cash register closing in the
  system every day will pay, because it catches revenue leaks. This is a
  hypothesis with no evidence yet.
- **What would have to be true:**
  1. The pilot closes the cash register in the system on most business days.
  2. The director actually looks at it.
  3. Leaks exist and can be measured.
- **Work:** measure how often the closing is done; run one interview with the
  director; make a **proposed** paid offer by 2027-02-28.
- **Success metric:** a signed paid agreement (any amount) by 2027-03-31.
- **Kill criteria:** the closing or vouchers go unused in 4 of 6 weeks, or the
  director turns down any price. Re-interview for the real value and redo the
  strategy.

## 4. Strategic boundaries (draft — **overridden by D4**)

Original draft:
- NOT: new modules this quarter.
- NOT: further development of FHIR, form builder, patient portal, care
  programmes, DICOM imaging, i18n beyond French. Hide them from the pilot's
  menu unless used.
- NOT: onboarding a 2nd hospital until Bet A's metric holds for 4 weeks.
- NOT: more Remita work.
- DEFER: multi-site (revisit when a multi-site group signs an LOI); live
  mobile money integration (revisit when it becomes a condition for paying);
  asyncHandler/TODOS hygiene (only on routes touched for Bet A).

**Still in force after D4:** no 2nd hospital until Bet A's metric holds;
multi-site deferred; hygiene only on routes being touched.

### Consequences of D4 (to watch)
- One developer now carries Bet A plus seven feature streams. This raises
  pre-mortem risk R2 (regressions from fixes) and could dilute Bet A.
  **Proposed guard:** every new feature stream must pass the Bet A core
  workflow test before deploy, and Bet A's remaining items are done before
  any feature stream starts.
- Live mobile money integration supports Bet B if the pilot pays by mobile
  money. That is worth checking in the director interview.
- Proposed order after Bet A's monitoring baseline: live mobile money → the
  rest. `[TBD, requires: product owner sequencing decision]`

## 5. Pre-mortem summary

*Scenario: it's 2027-06-30 and the pilot has quietly gone back to paper. No
hospital is paying.*

The likelihood and impact ratings are hypotheses.

| # | What went wrong | Likelihood | Impact | When we'd notice |
|---|---|---|---|---|
| R1 | The pilot quietly dropped back to paper before the reliability work landed; nobody measured usage | High | High | Late |
| R2 | Fixes kept causing regressions (no frontend tests, deploys straight to prod); **made worse by D4** | High | High | At deploy |
| R3 | A data loss or integrity incident (DDL on boot, reset-db script, no restore drill) | Med | Very high | At the incident |
| R4 | The pilot liked it but wouldn't pay; value never shown in francs | Med | High | Late |
| R5 | Unknown: Cameroon data-hosting rules apply to patient data on Neon hosted abroad | Low? | High | Late |

**Mitigations for the top 3** (owner: product owner, **proposed**)
- **R1:**
  - **Prevention:** a weekly 15-minute call with the pilot, plus a daily usage
    counter (patients registered, invoices, closings).
  - **Detection:** usage below its 2-week average for 2 days.
  - **Contingency:** an on-site visit or screen-share within the week.
  - **Deadline:** 2027-01-15.
- **R2:**
  - **Prevention:** a behavioral core-workflow e2e test in CI that gates
    deploys, plus a Railway staging environment.
  - **Detection:** a 5xx alert within 1 hour of a deploy (now possible via
    `[HTTP5XX]` logs and `/api/admin/metrics`).
  - **Contingency:** Railway rollback.
  - **Deadline:** 2027-01-31.
- **R3:**
  - **Prevention:** retire the DDL in `init.ts`; confirm Neon point-in-time
    recovery; run one restore drill.
  - **Detection:** a weekly `verify-audit-log.ts` run.
  - **Contingency:** a restore runbook in `docs/operations.md`.
  - **Deadline:** 2027-01-31.

## 6. Success criteria and review cadence

| Bet | Leading (week 4, ~2027-01-26) | Lagging (2027-03-31) | Target (proposed) |
|---|---|---|---|
| A | Monitoring live and baseline captured; Redis sessions running; core e2e test gating deploys | User-reported kick-outs; core 5xx rate | 0 kick-outs and under 0.5% 5xx for 4 weeks in a row |
| B | Share of business days with a closing done in the system; whether the director reviews it | Signed paid agreement | Closing on at least 80% of business days; agreement signed by 2027-03-31 |

- **Weekly:** incidents, 5xx rate (`/api/admin/metrics`), pilot usage, the
  pilot call.
- **Monthly:** closing usage, scope (new route files and feature streams from
  D4), R1–R3 mitigations.
- **Quarterly (2027-03-31):** keep, adjust or kill each bet.

## Bet A progress — 2026-12-29

**Correction to an earlier diagnosis.** The September note said a backend
restart wipes in-memory sessions and logs every user out. Re-reading
`middleware/auth.ts` disproves this. Authentication is a stateless JWT: after a
restart the in-memory activity map is empty, and `isSessionExpired` treats an
unknown user as a first request, so no one is logged out. The September
kick-out came from the boot crash-loop itself (503s while the app was down).
What a restart actually loses without Redis:
1. **Token revocations.** Logged-out or revoked tokens become valid again
   until they expire. This is a security gap.
2. **Inactivity tracking**, which resets to zero.

So Redis is still worth having, for security and to prepare for multiple
replicas, but it is not the kick-out fix. The kick-out fix is to stop crash
loops: the boot healthcheck below, plus retiring the DDL in `init.ts`.

**Shipped in code (not yet deployed):**
- `services/session.ts`:
  - The Redis client is kept for the process lifetime and reconnects by
    itself.
  - While Redis is down, every call falls back to the in-memory store instead
    of failing open on revocations.
  - Revocations are also written to memory.
  - 1 s command timeout, so a session lookup can't stall a request.
  - `family: 0` for Railway's IPv6-only private network.
  - New `getSessionStoreStatus()`.
- `middleware/http-metrics.ts` (new):
  - One `[HTTP5XX] {route,status,ms}` log line per 5xx, and `[HTTPSLOW]` for
    requests over 3 s. Ids are normalised to `:id`, so no patient identifiers
    reach the logs.
  - 24 h of per-minute counters.
- `GET /api/health`: pings the database (2 s timeout) and returns **503 when
  the DB is down**. Also reports session-store state, uptime and the deployed
  commit.
- `GET /api/admin/metrics` (admin only): requests and 5xx for the last 1 h and
  24 h, top failing routes, process start time (a recent one means an
  unplanned restart), session store state and memory.
- `index.ts`: `[PROCESS]` log lines on start, SIGTERM, uncaughtException and
  unhandledRejection.
- `railway.json` (new): deploy healthcheck on `/api/health`. A build that
  crash-loops on boot no longer replaces the running version. Restart policy
  is ON_FAILURE.
- Tests: `__tests__/monitoring.test.ts` (5 new tests). The suite passes at
  152/152 and `tsc` is clean.

**Manual steps remaining (infrastructure, product owner):**
1. Add a Redis service in the Railway project. Set `REDIS_URL` on the app
   service to the private URL (`redis://default:<pass>@redis.railway.internal:6379`).
2. Deploy. Confirm the log line `[SESSION] Redis ready` and that
   `/api/health` returns `"sessionStore":"redis"`.
3. Point an external uptime monitor (UptimeRobot, Better Stack free tier, or
   similar) at `https://<app>/api/health`, every 5 minutes, alerting you by
   SMS or email.
4. After 7 days, read `/api/admin/metrics` and record the 5xx-rate baseline
   in this doc.

## Decision Frame
- **Recommendation:** Finish Bet A's monitoring baseline and the crash-loop
  fixes before starting the D4 feature streams. Run Bet B's director
  interview in parallel.
- **Trade-off:** D4 buys breadth and more to show prospects, at the cost of
  one developer's focus on the pilot's reliability.
- **Confidence:** Medium for Bet A (commit history, a real complaint, known
  root causes). Low for Bet B (reasoning only, no data).
- **Owner:** product owner (proposed).
- **Decision Date:** 2026-12-29 for D1–D4. Sequencing of the D4 streams:
  `[TBD, requires: product owner decision]`.
- **Revisit Trigger:** Bet A's kill criteria fire, the 5xx baseline comes out
  above 2%, a 2nd hospital asks to sign before 2027-03-31, or the pilot
  threatens to leave.

## Unknowns and evidence gaps
- No usage, uptime or 5xx baseline yet. Monitoring code is ready but not
  deployed.
- No structured pilot feedback: satisfaction, willingness to pay, which
  modules are used.
- Whether the pilot needs any of the D4 features. D4 was decided without that
  evidence.
- Cameroon data-residency rules (R5).
- Leeward's automated reconciliation scripts didn't run (this copy ships
  without them). The document was checked by hand.

## Readiness
**PASS, for direction only.** The bets have falsifiable theses, kill criteria
and grounding in the pilot. The limitations above stay attached. Boundaries
are now reduced by D4.

## Next artifacts
- `leeward:discovery-interview-prep`: one interview with the pilot director
  (tests Bet B, gives the satisfaction baseline, and checks whether the pilot
  needs the D4 features).
- `leeward:sprint-planning`: January sprints for Bet A's remaining items,
  then the D4 streams.
