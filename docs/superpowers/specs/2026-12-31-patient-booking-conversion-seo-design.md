# Patient booking conversion + search/agent visibility — short design

Approved 2026-12-31 ("go ahead" on the proposal).

## Intent
Each deployment's front page belongs to one hospital, and its visitors are patients
(and staff). Turn it into a booking page: show the next free slot, let a patient
pick a time before any sign-in, and make the hospital, its services and how to book
readable by search engines and by AI agents (which mostly do not run JavaScript).

## Goals
- Front page leads with "Prenez rendez-vous à <hôpital>", the next real free slot,
  one button, the hospital's services, contact details and trust lines.
- Booking: choose service, day and time first; the texted code only confirms.
- Every slot offered online belongs to a doctor who works then and is free, so the
  double-booking rule (PR #17/#18) protects it.
- The HTML served for `/` and `/portail` carries the hospital's name, a description,
  services, contact, canonical URL, Open Graph tags and schema.org `Hospital`
  data with a `ReserveAction`; readable text inside the page for agents.
- `robots.txt` (staff app, login, API out of search), `sitemap.xml`, `llms.txt`.
- Funnel counts per day: front-page visits → slot picked → code requested →
  booking confirmed, visible to admins.

## Non-goals / anti-goals
- No invented ratings, reviews, numbers or testimonials; no claim the slot is
  "held" while the patient types the code (it is not).
- No personal data in funnel counts (counters per day only), no third-party
  trackers.
- Staff app pages stay out of search (`noindex`).
- No separate vendor marketing site (different audience; not asked).

## Approach (chosen)
Server-side injection into the single-page app's HTML: the Express fallback that
already serves `index.html` fills in head tags and a static body for public paths,
from the hospital's settings (cached 5 min). React replaces the static body on load.
- Rejected: prerender at build time — the hospital name and services live in the
  database, per deployment.
- Rejected: full server rendering of React — far larger change for two pages.

## Decisions
- `GET /api/portail/disponibilites?date&service_id` → one entry per free time with
  the doctor who takes it (`listFreeSlots` per active doctor; doctors of that
  service when one is chosen). No doctor with published hours → the old generic
  slots without a doctor, so hospitals without agendas keep working.
- `GET /api/portail/prochain-creneau?service_id` → first free slot in 14 days or
  null; the front page omits the line when null.
- Funnel: table `portail_funnel(jour, etape, total)`; `POST /api/portail/funnel`
  accepts `accueil | creneau | code_demande`; `confirme` is counted by the server
  when a portal booking succeeds; `GET /api/portail/funnel` admin only; shown on the
  Reports page.
- Deep link from the front page: `/portail?service=&date=&heure=&medecin=`
  preselects the slot.
- Base URL for canonical/sitemap: `PUBLIC_URL`, else `FRONTEND_URL`, else the request.
- Branding response gains the public contact fields (address, city, phone, email).
- Copy in fr (primary), en, es, pt.

## Left to the builder
Exact wording beyond the headline, layout details within the existing design system.
