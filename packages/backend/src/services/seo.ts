/**
 * What search engines and AI agents read. The app is a single-page React app:
 * without this, every URL answered an empty shell titled "Hospital ERP", and
 * agents that do not run JavaScript saw nothing at all.
 *
 * For the public pages (front page, booking page) the server fills the HTML
 * with the hospital's name, description, services, contact, canonical URL,
 * Open Graph tags, schema.org data (a Hospital that takes bookings online) and
 * readable text. React replaces that text when it starts. Every other page is
 * marked noindex. robots.txt, sitemap.xml and llms.txt are built from the same
 * profile.
 *
 * Nothing here is invented: no ratings, reviews or figures.
 */
import type { PublicProfile } from './public-profile.js';
import type { OpenSlot } from './portal-availability.js';

export type NextSlot = (OpenSlot & { date: string }) | null;

/** Public pages, indexed and listed in the sitemap. */
export const PUBLIC_PATHS = ['/', '/portail'] as const;

export const esc = (s: string): string =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');

/** JSON inside <script>: "</script>" or "<!--" in a name must not close it. */
const jsonForScript = (v: unknown): string =>
  JSON.stringify(v).replace(/</g, '\\u003c').replace(/>/g, '\\u003e').replace(/&/g, '\\u0026').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');

const isWebUrl = (u: string | null): u is string => !!u && /^https?:\/\//.test(u);

export function slotLabel(slot: NonNullable<NextSlot>): string {
  const day = new Date(`${slot.date}T12:00:00Z`).toLocaleDateString('fr-FR', { weekday: 'long', day: 'numeric', month: 'long', timeZone: 'UTC' });
  const doctor = slot.medecin_nom ? ` avec Dr ${[slot.medecin_prenom, slot.medecin_nom].filter(Boolean).join(' ')}` : '';
  return `${day} à ${slot.heure.replace(':', ' h ')}${doctor}`;
}

const place = (p: PublicProfile): string => (p.ville ? ` à ${p.ville}` : '');

export function description(p: PublicProfile): string {
  const services = p.services.slice(0, 6).map(s => s.nom).join(', ');
  return `Prenez rendez-vous en ligne avec ${p.nom}${place(p)}`
    + (services ? ` : ${services}.` : '.')
    + ' Choisissez votre créneau, confirmation par SMS.';
}

export function structuredData(p: PublicProfile, base: string): Record<string, unknown> {
  const data: Record<string, unknown> = {
    '@context': 'https://schema.org',
    '@type': 'Hospital',
    name: p.nom,
    url: `${base}/`,
    description: description(p),
    potentialAction: {
      '@type': 'ReserveAction',
      name: 'Prendre rendez-vous',
      target: {
        '@type': 'EntryPoint',
        urlTemplate: `${base}/portail`,
        inLanguage: 'fr',
        actionPlatform: ['https://schema.org/DesktopWebPlatform', 'https://schema.org/MobileWebPlatform'],
      },
      result: { '@type': 'Reservation', name: 'Rendez-vous médical' },
    },
  };
  if (p.telephone) data.telephone = p.telephone;
  if (p.email) data.email = p.email;
  if (p.adresse || p.ville || p.code_pays) {
    data.address = {
      '@type': 'PostalAddress',
      ...(p.adresse ? { streetAddress: p.adresse } : {}),
      ...(p.ville ? { addressLocality: p.ville } : {}),
      ...(p.code_pays ? { addressCountry: p.code_pays } : {}),
    };
  }
  if (isWebUrl(p.logo_url)) data.logo = p.logo_url;
  if (p.services.length) {
    data.hasOfferCatalog = {
      '@type': 'OfferCatalog',
      name: 'Services',
      itemListElement: p.services.map(s => ({ '@type': 'Offer', itemOffered: { '@type': 'Service', name: s.nom } })),
    };
  }
  return data;
}

function page(path: string, p: PublicProfile, next: NextSlot): { title: string; body: string } {
  const services = p.services.length
    ? `<h2>Nos services</h2><ul>${p.services.map(s => `<li><a href="/portail?service=${s.id}">${esc(s.nom)}</a></li>`).join('')}</ul>`
    : '';
  const contactLines = [p.adresse, p.ville].filter(Boolean).map(esc).join(', ');
  const contact = (contactLines || p.telephone || p.email)
    ? `<h2>Nous contacter</h2><address>${contactLines ? `${contactLines}<br>` : ''}${p.telephone ? `Téléphone : <a href="tel:${esc(p.telephone.replace(/\s+/g, ''))}">${esc(p.telephone)}</a><br>` : ''}${p.email ? `E-mail : <a href="mailto:${esc(p.email)}">${esc(p.email)}</a>` : ''}</address>`
    : '';
  const nextLine = next ? `<p>Prochain créneau libre : <strong>${esc(slotLabel(next))}</strong>.</p>` : '';
  // Only true when slots belong to doctors (published hours): no doctor, no guard.
  const guarded = !!next?.medecin_id;
  const steps = `<ol><li>Choisissez le service, le jour et l’heure.</li><li>Recevez un code par SMS pour confirmer.</li>${guarded ? '<li>Votre rendez-vous est enregistré : ce créneau ne peut pas être attribué à un autre patient.</li>' : ''}</ol>`;

  if (path === '/portail') {
    return {
      title: `Prendre rendez-vous en ligne — ${p.nom}`,
      body: `<main><h1>Prendre rendez-vous en ligne — ${esc(p.nom)}</h1>${nextLine}${steps}${services}${contact}<p><a href="/">Accueil</a></p></main>`,
    };
  }
  return {
    title: `${p.nom} — Prendre rendez-vous en ligne${p.ville ? ` à ${p.ville}` : ''}`,
    body: `<main><h1>Prenez rendez-vous à ${esc(p.nom)}</h1><p>${esc(description(p))}</p>${nextLine}<p><a href="/portail">Choisir un créneau</a></p>${steps}${services}${contact}</main>`,
  };
}

/** The app's index.html, filled in for a public page. */
export function renderPublicHtml(template: string, path: string, base: string, p: PublicProfile, next: NextSlot): string {
  const { title, body } = page(path, p, next);
  const url = `${base}${path === '/' ? '/' : path}`;
  const desc = description(p);
  const head = [
    `<meta name="description" content="${esc(desc)}">`,
    `<link rel="canonical" href="${esc(url)}">`,
    '<meta name="robots" content="index, follow">',
    '<meta property="og:type" content="website">',
    `<meta property="og:site_name" content="${esc(p.nom)}">`,
    `<meta property="og:title" content="${esc(title)}">`,
    `<meta property="og:description" content="${esc(desc)}">`,
    `<meta property="og:url" content="${esc(url)}">`,
    '<meta property="og:locale" content="fr_FR">',
    ...(isWebUrl(p.logo_url) ? [`<meta property="og:image" content="${esc(p.logo_url)}">`] : []),
    '<meta name="twitter:card" content="summary">',
    `<link rel="alternate" type="text/plain" title="Résumé pour les assistants (llms.txt)" href="${esc(base)}/llms.txt">`,
    `<script type="application/ld+json">${jsonForScript(structuredData(p, base))}</script>`,
  ].join('\n  ');
  let html = template.replace(/<title>[^<]*<\/title>/, `<title>${esc(title)}</title>`);
  html = html.replace('</head>', `  ${head}\n</head>`);
  html = html.replace(/<div id="root">\s*<\/div>/, `<div id="root">${body}</div>`);
  return html;
}

export function robotsTxt(base: string): string {
  return [
    'User-agent: *',
    'Allow: /$',
    'Allow: /portail',
    'Allow: /llms.txt',
    'Disallow: /app',
    'Disallow: /login',
    'Disallow: /api/',
    'Disallow: /uploads/',
    '',
    `Sitemap: ${base}/sitemap.xml`,
    '',
  ].join('\n');
}

export function sitemapXml(base: string, lastmod: string): string {
  const urls = PUBLIC_PATHS.map(p => `  <url><loc>${esc(`${base}${p}`)}</loc><lastmod>${lastmod}</lastmod><changefreq>daily</changefreq><priority>${p === '/' ? '1.0' : '0.9'}</priority></url>`);
  return `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join('\n')}\n</urlset>\n`;
}

/** Plain summary for AI assistants (https://llmstxt.org). */
export function llmsTxt(base: string, p: PublicProfile, next: NextSlot, timeZone: string): string {
  const lines = [
    `# ${p.nom}`,
    '',
    `> Établissement de santé${place(p)}. Les patients prennent rendez-vous en ligne sur ${base}/portail : ils choisissent le service, le jour et l'heure, puis confirment avec un code reçu par SMS ou e-mail. Seul le patient peut confirmer (code personnel).`,
    '',
    '## Prendre rendez-vous',
    '',
    `- [Page de réservation](${base}/portail) : choix du service, du jour et de l'heure ; confirmation par code.`,
    `- Créneaux libres d'un jour (JSON, public) : \`GET ${base}/api/portail/disponibilites?date=AAAA-MM-JJ&service_id=ID\` — chaque créneau indique le médecin.`,
    `- Prochain créneau libre (JSON, public) : \`GET ${base}/api/portail/prochain-creneau?service_id=ID\``,
    `- Liste des services (JSON, public) : \`GET ${base}/api/portail/services\``,
    `- Les heures sont celles de l'établissement (fuseau ${timeZone}).`,
    ...(next ? [`- Prochain créneau libre au moment de cette page : ${slotLabel(next)}.`] : []),
    ...(next?.medecin_id ? ['- Un créneau réservé ne peut pas être attribué à un autre patient.'] : []),
  ];
  if (p.services.length) {
    lines.push('', '## Services', '', ...p.services.map(s => `- ${s.nom} — [réserver](${base}/portail?service=${s.id})`));
  }
  const contact = [
    p.adresse || p.ville ? `- Adresse : ${[p.adresse, p.ville].filter(Boolean).join(', ')}` : '',
    p.telephone ? `- Téléphone : ${p.telephone}` : '',
    p.email ? `- E-mail : ${p.email}` : '',
  ].filter(Boolean);
  if (contact.length) lines.push('', '## Contact', '', ...contact);
  lines.push('', '## Confidentialité', '', "- Les dossiers patients et l'espace du personnel ne sont pas publics et ne doivent pas être explorés.", '');
  return lines.join('\n');
}
