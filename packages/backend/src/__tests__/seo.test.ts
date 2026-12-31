/**
 * What search engines and AI agents read. Before, every URL answered an empty
 * shell titled "Hospital ERP": no name, no description, no text without
 * JavaScript, no robots.txt or sitemap, and the staff app was indexable.
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';

const overrides: Record<string, (...a: unknown[]) => unknown> = {};
const fallback = (method: string): unknown => {
  if (method === 'findMany' || method === 'groupBy') return [];
  if (method === 'count') return 0;
  if (method.startsWith('find')) return null;
  return {};
};
const model = (name: string) => new Proxy({}, {
  get: (_t, method: string) => async (...a: unknown[]) => {
    const o = overrides[`${name}.${method}`];
    return o ? o(...a) : fallback(method);
  },
});
const prismaProxy: Record<string, unknown> = new Proxy({}, {
  get: (_t, key: string) => {
    if (key === '$queryRaw' || key === '$executeRaw' || key === '$queryRawUnsafe') return async () => [];
    if (key === 'then') return undefined;
    return model(key);
  },
});
jest.unstable_mockModule('../config/db.js', () => ({ prisma: prismaProxy, query: jest.fn(async () => ({ rows: [] })), pool: {}, getClient: jest.fn(), default: { prisma: prismaProxy } }));

const sent: Array<{ to: string; message: string }> = [];
const mockSendSms = jest.fn(async (to: string, message: string) => { sent.push({ to, message }); return { success: true }; });
const mockSendEmail = jest.fn(async (to: string, _s: string, html: string) => { sent.push({ to, message: html }); return { success: true }; });
jest.unstable_mockModule('../services/notification.js', () => ({
  sendNotification: jest.fn(async () => ({ channel: 'sms', success: true })),
  sendSms: mockSendSms,
  sendEmail: mockSendEmail,
  default: { sendNotification: jest.fn(), sendSms: mockSendSms, sendEmail: mockSendEmail },
}));

process.env.JWT_SECRET = 'test-secret-do-not-use-in-production-xxxxxxxxxxxxxxxx';
process.env.NODE_ENV = 'test';
process.env.PUBLIC_URL = 'https://rdv.example-hopital.cm';

const { default: app } = await import('../app.js');
const { default: request } = await import('supertest');
const { clearPublicProfileCache } = await import('../services/public-profile.js');
const { clearNextSlotCache } = await import('../services/portal-availability.js');
const seo = await import('../services/seo.js');

const settings = [
  { cle: 'nom_etablissement', valeur: 'Hôpital Saint-Luc <Douala>' },
  { cle: 'ville_etablissement', valeur: 'Douala' },
  { cle: 'adresse_etablissement', valeur: 'Rue Joss, Bonanjo' },
  { cle: 'telephone_etablissement', valeur: '+237 233 42 00 00' },
  { cle: 'email_etablissement', valeur: 'contact@saint-luc.example' },
  { cle: 'code_pays', valeur: 'CM' },
  { cle: 'logo_url', valeur: 'data:image/png;base64,AAAA' },
];

beforeEach(() => {
  for (const k of Object.keys(overrides)) delete overrides[k];
  clearPublicProfileCache();
  clearNextSlotCache();
  overrides['setting.findMany'] = async () => settings;
  overrides['service.findMany'] = async () => [{ id: 11, nom: 'Médecine générale' }, { id: 12, nom: 'Pédiatrie' }];
});

const ldJson = (html: string) => JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)![1]);

describe('the front page, as a crawler receives it (no JavaScript)', () => {
  it('names the hospital and how to book, in the HTML itself', async () => {
    const res = await request(app).get('/');
    expect(res.status).toBe(200);
    expect(res.text).toContain('<title>Hôpital Saint-Luc &lt;Douala&gt; — Prendre rendez-vous en ligne à Douala</title>');
    expect(res.text).toMatch(/<meta name="description" content="Prenez rendez-vous en ligne avec Hôpital Saint-Luc &lt;Douala&gt; à Douala : Médecine générale, Pédiatrie\./);
    expect(res.text).toContain('<link rel="canonical" href="https://rdv.example-hopital.cm/">');
    expect(res.text).toContain('<h1>Prenez rendez-vous à Hôpital Saint-Luc &lt;Douala&gt;</h1>');
    expect(res.text).toContain('<a href="/portail?service=12">Pédiatrie</a>');
    expect(res.text).toContain('href="tel:+237233420000"');
    expect(res.headers['x-robots-tag']).toBeUndefined();
  });

  it('describes a Hospital that takes bookings online, without invented ratings', async () => {
    const data = ldJson((await request(app).get('/')).text);
    expect(data['@type']).toBe('Hospital');
    expect(data.name).toBe('Hôpital Saint-Luc <Douala>');
    expect(data.address).toEqual({ '@type': 'PostalAddress', streetAddress: 'Rue Joss, Bonanjo', addressLocality: 'Douala', addressCountry: 'CM' });
    expect(data.potentialAction.target.urlTemplate).toBe('https://rdv.example-hopital.cm/portail');
    expect(data.hasOfferCatalog.itemListElement).toHaveLength(2);
    expect(data).not.toHaveProperty('aggregateRating');
    expect(data).not.toHaveProperty('review');
    expect(data).not.toHaveProperty('logo'); // a data: URI is not a web address
  });

  it('a name containing </script> cannot break out of the data block', async () => {
    overrides['setting.findMany'] = async () => [{ cle: 'nom_etablissement', valeur: 'X</script><script>alert(1)</script>' }];
    const html = (await request(app).get('/')).text;
    expect(html).not.toContain('<script>alert(1)</script>');
    expect(ldJson(html).name).toBe('X</script><script>alert(1)</script>');
  });

  it('the booking page is public too', async () => {
    const res = await request(app).get('/portail');
    expect(res.text).toContain('<title>Prendre rendez-vous en ligne — Hôpital Saint-Luc &lt;Douala&gt;</title>');
    expect(res.text).toContain('<link rel="canonical" href="https://rdv.example-hopital.cm/portail">');
  });
});

describe('the staff app stays out of search', () => {
  it.each(['/app', '/app/patients/3', '/login'])('%s is noindex', async (p) => {
    const res = await request(app).get(p);
    expect(res.headers['x-robots-tag']).toBe('noindex, nofollow');
    expect(res.text).not.toContain('application/ld+json');
  });
});

describe('robots.txt, sitemap.xml, llms.txt', () => {
  it('robots keeps the app, sign-in, API and files out and points to the sitemap', async () => {
    const res = await request(app).get('/robots.txt');
    expect(res.type).toBe('text/plain');
    for (const line of ['Disallow: /app', 'Disallow: /login', 'Disallow: /api/', 'Disallow: /uploads/', 'Allow: /portail', 'Sitemap: https://rdv.example-hopital.cm/sitemap.xml']) {
      expect(res.text).toContain(line);
    }
  });

  it('the sitemap lists the two public pages', async () => {
    const res = await request(app).get('/sitemap.xml');
    expect(res.text).toContain('<loc>https://rdv.example-hopital.cm/</loc>');
    expect(res.text).toContain('<loc>https://rdv.example-hopital.cm/portail</loc>');
    expect(res.text.match(/<url>/g)).toHaveLength(2);
  });

  it('llms.txt tells an assistant how to find a slot and book', async () => {
    const res = await request(app).get('/llms.txt');
    expect(res.status).toBe(200);
    expect(res.text.startsWith('# Hôpital Saint-Luc <Douala>')).toBe(true);
    expect(res.text).toContain('GET https://rdv.example-hopital.cm/api/portail/disponibilites?date=AAAA-MM-JJ');
    expect(res.text).toContain('- Pédiatrie — [réserver](https://rdv.example-hopital.cm/portail?service=12)');
    expect(res.text).toContain('Téléphone : +237 233 42 00 00');
  });
});

describe('the "slot cannot go to someone else" promise', () => {
  const profile = { nom: 'H', logo_url: null, adresse: '', ville: '', telephone: '', email: '', code_pays: '', services: [] };
  it('is made only when the next slot belongs to a doctor', () => {
    const withDoctor = { date: '2031-03-03', heure: '08:30', medecin_id: 2, medecin_nom: 'Martin', medecin_prenom: 'Jean', specialite: null };
    const noDoctor = { ...withDoctor, medecin_id: null, medecin_nom: null, medecin_prenom: null };
    const shell = '<html><head><title>x</title></head><body><div id="root"></div></body></html>';
    expect(seo.renderPublicHtml(shell, '/', 'https://h', profile, withDoctor)).toContain('ne peut pas être attribué');
    expect(seo.renderPublicHtml(shell, '/', 'https://h', profile, noDoctor)).not.toContain('ne peut pas être attribué');
    expect(seo.slotLabel(withDoctor)).toBe('lundi 3 mars à 08 h 30 avec Dr Jean Martin');
  });
});
