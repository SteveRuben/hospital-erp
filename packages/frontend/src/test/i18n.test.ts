/**
 * Translation guard. The reception workflow (login, dashboard, patients,
 * patient record, queue, parcours, shell) shows no hard-coded French: every
 * visible string goes through t(), and every key exists in all four
 * languages.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import fr from '../i18n/fr.json';
import en from '../i18n/en.json';
import es from '../i18n/es.json';
import pt from '../i18n/pt.json';

import { hardCoded } from './hardcoded';

const SRC = path.resolve(__dirname, '..');
const read = (rel: string) => fs.readFileSync(path.join(SRC, rel), 'utf8');

export const TRANSLATED_FILES = [
  'pages/Login.tsx',
  'pages/Dashboard.tsx',
  'pages/Patients.tsx',
  'pages/PatientForm.tsx',
  'pages/PatientDetail.tsx',
  'pages/FileAttente.tsx',
  'pages/Parcours.tsx',
  'components/Layout.tsx',
  'pages/Consultations.tsx',
  'pages/ConsultationForm.tsx',
  'pages/RendezVous.tsx',
  'pages/RendezVousForm.tsx',
  'components/PatientTypeahead.tsx', 'pages/Laboratoire.tsx', 'pages/ExamenForm.tsx', 'components/ExamenFichiers.tsx', 'pages/Facturation.tsx', 'pages/FactureForm.tsx', 'pages/Finances.tsx', 'pages/Pharmacie.tsx',
  'pages/Services.tsx', 'pages/ServiceForm.tsx', 'pages/Facilities.tsx', 'pages/FacilityDetail.tsx', 'pages/FacilityForm.tsx', 'pages/Assurances.tsx', 'pages/AssuranceForm.tsx', 'pages/Utilisateurs.tsx', 'pages/UtilisateurForm.tsx', 'pages/Habilitations.tsx', 'pages/Securite.tsx', 'pages/ParametresGeneraux.tsx', 'pages/Impressions.tsx', 'pages/Configuration.tsx', 'pages/ListesReference.tsx', 'pages/CatalogueExamens.tsx', 'pages/Concepts.tsx', 'pages/Import.tsx',
  'pages/Garde.tsx',
  'pages/Imagerie.tsx',
  'pages/Lits.tsx',
  'pages/AdmissionForm.tsx',
  'pages/Visites.tsx',
  'pages/Orders.tsx',
  'pages/Programmes.tsx',
  'pages/Medecins.tsx',
  'pages/MedecinForm.tsx',
  'pages/AgendaMedecin.tsx',
  'pages/ListesPatients.tsx',
  'pages/Recherche.tsx',
  'pages/PatientMerge.tsx',
  'pages/PharmacieMedicamentForm.tsx',
  'pages/TarifForm.tsx',
  'pages/ChangePassword.tsx', 'pages/Profil.tsx', 'pages/Landing.tsx', 'pages/Portail.tsx', 'components/MfaDialog.tsx', 'components/MentionHandleDialog.tsx',
  'pages/Rapports.tsx', 'pages/Chat.tsx', 'pages/Formulaires.tsx', 'pages/Documentation.tsx',
];

describe('i18n dictionaries', () => {
  const dicts = { fr, en, es, pt } as Record<string, Record<string, string>>;
  it.each(['en', 'es', 'pt'])('%s has exactly the French keys', (l) => {
    const want = Object.keys(fr).sort();
    const got = Object.keys(dicts[l]).sort();
    expect(want.filter((k) => !got.includes(k)), `missing in ${l}`).toEqual([]);
    expect(got.filter((k) => !want.includes(k)), `extra in ${l}`).toEqual([]);
  });
  it.each(['fr', 'en', 'es', 'pt'])('%s has no empty value', (l) => {
    expect(Object.entries(dicts[l]).filter(([, v]) => !String(v).trim()).map(([k]) => k)).toEqual([]);
  });
  it('every literal t() key used in the reception files exists in French', () => {
    const missing: string[] = [];
    for (const f of TRANSLATED_FILES) {
      for (const m of read(f).matchAll(/\bt\(\s*'([\w.]+)'/g)) if (!(m[1] in fr)) missing.push(`${f}: ${m[1]}`);
    }
    expect(missing).toEqual([]);
  });
});

describe('reception workflow has no hard-coded text', () => {
  it('the detector finds the kinds of strings it is meant to', () => {
    expect(hardCoded('<h1 className="x">Patients</h1>')).toEqual(['1: Patients']);
    expect(hardCoded('<button title="Fermer">')).toEqual(['1: Fermer']);
    expect(hardCoded("showSnackbar('Patient créé', 'success')")).toEqual(['1: Patient créé']);
    expect(hardCoded('<span>{n} patients</span>')).toEqual(['1: patients']);
    expect(hardCoded('<i className="bi"></i>Votre texte</span>')).toEqual(['1: Votre texte']);
    expect(hardCoded("<span>{isEdit ? 'Modifier' : 'Créer le patient'}</span>")).toEqual(['1: Modifier', '1: Créer le patient']);
    expect(hardCoded("<b className={on ? 'active' : 'tag-blue'}>{x ? '-' : ''}</b>")).toEqual([]);
    expect(hardCoded('useState<Foo | null>(null); if (a > 0 && b < 2) {}')).toEqual([]);
    expect(hardCoded("<h1>{t('a.b')}</h1> {x > 1 && <i/>} <span>{kg} kg</span>")).toEqual([]);
    expect(hardCoded('<input placeholder="EXM-GLY" /> <b>XOF</b>')).toEqual([]);
    expect(hardCoded('<b>ATTENTION danger</b>')).toEqual(['1: ATTENTION danger']);
  });
  it.each(TRANSLATED_FILES)('%s', (f) => {
    expect(hardCoded(read(f))).toEqual([]);
  });
});
