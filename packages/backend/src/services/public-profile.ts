/**
 * What the hospital shows the public: name, contact and services. Used by the
 * branding response, the front page served to search engines, robots/sitemap
 * and llms.txt. Cached briefly: the front page is the most visited URL.
 */
import { prisma } from '../config/db.js';

export interface PublicProfile {
  nom: string;
  logo_url: string | null;
  adresse: string;
  ville: string;
  telephone: string;
  email: string;
  code_pays: string;
  services: Array<{ id: number; nom: string }>;
}

const KEYS = ['nom_etablissement', 'logo_url', 'adresse_etablissement', 'ville_etablissement', 'telephone_etablissement', 'email_etablissement', 'code_pays'];
const CACHE_MS = 5 * 60_000;
let cached: { at: number; value: PublicProfile } | null = null;

export async function loadPublicProfile(): Promise<PublicProfile> {
  if (cached && Date.now() - cached.at < CACHE_MS) return cached.value;
  const [rows, services] = await Promise.all([
    prisma.setting.findMany({ where: { cle: { in: KEYS } }, select: { cle: true, valeur: true } }),
    prisma.service.findMany({ where: { actif: true }, select: { id: true, nom: true }, orderBy: { nom: 'asc' } }),
  ]);
  const map: Record<string, string> = {};
  for (const r of rows) map[r.cle] = (r.valeur ?? '').trim();
  const value: PublicProfile = {
    nom: map.nom_etablissement || 'Hospital ERP',
    logo_url: map.logo_url || null,
    adresse: map.adresse_etablissement || '',
    ville: map.ville_etablissement || '',
    telephone: map.telephone_etablissement || '',
    email: map.email_etablissement || '',
    code_pays: map.code_pays || '',
    services,
  };
  cached = { at: Date.now(), value };
  return value;
}

/** After a settings or services change, and in tests. */
export function clearPublicProfileCache(): void { cached = null; }
