/**
 * Style guard (UI refresh). Pages listed in MIGRATED_PAGES must not carry
 * hard-coded colours or literal sizes in inline styles: those bypass the
 * hospital's theme and the shared scales. Computed values (a percentage
 * width, a value from a variable) stay allowed.
 */
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const SRC = path.resolve(__dirname, '..');

/** Files (relative to src/) already moved onto the shared styles. */
export const MIGRATED_PAGES: string[] = [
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

/** Every `style={{ … }}` literal in a source file, with its line number. */
export function inlineStyles(source: string): Array<{ line: number; text: string }> {
  const out: Array<{ line: number; text: string }> = [];
  const re = /style=\{\{([\s\S]*?)\}\}/g;
  for (const m of source.matchAll(re)) {
    out.push({ line: source.slice(0, m.index).split('\n').length, text: m[1] });
  }
  return out;
}

/** Why a single inline style body is not allowed, or null when it is fine. */
export function violation(styleBody: string): string | null {
  if (/#[0-9a-fA-F]{3,8}\b/.test(styleBody)) return 'hard-coded colour';
  if (/\brgba?\(/.test(styleBody)) return 'hard-coded colour';
  if (/\bfontSize\s*:\s*['"`][^'"`$]*['"`]/.test(styleBody)) return 'literal fontSize';
  if (/\bfontSize\s*:\s*\d/.test(styleBody)) return 'literal fontSize';
  if (/\b(padding|margin)(Top|Bottom|Left|Right)?\s*:\s*['"`][^'"`$]*['"`]/.test(styleBody)) return 'literal spacing';
  if (/\b(padding|margin)(Top|Bottom|Left|Right)?\s*:\s*\d/.test(styleBody)) return 'literal spacing';
  return null;
}

describe('style guard', () => {
  it('allows computed values and rejects literals (self-test)', () => {
    expect(violation(' width: `${pct}%` ')).toBeNull();
    expect(violation(' width: pct + "%" ')).toBeNull();
    expect(violation(" color: '#525252' ")).toBe('hard-coded colour');
    expect(violation(" fontSize: '0.75rem' ")).toBe('literal fontSize');
    expect(violation(" marginBottom: '1rem' ")).toBe('literal spacing');
    expect(violation(' padding: 8 ')).toBe('literal spacing');
    expect(inlineStyles('<a style={{ color: "#fff" }} />\n<b style={{ width: `${x}%` }} />')).toHaveLength(2);
  });

  it.each(MIGRATED_PAGES.length ? MIGRATED_PAGES : ['(none yet)'])('%s has no hard-coded inline styles', (file) => {
    if (file === '(none yet)') return;
    const source = fs.readFileSync(path.join(SRC, file), 'utf8');
    const bad = inlineStyles(source)
      .map((s) => ({ ...s, why: violation(s.text) }))
      .filter((s) => s.why)
      .map((s) => `${file}:${s.line} ${s.why}: style={{${s.text.trim()}}}`);
    expect(bad).toEqual([]);
  });
});
