/** Detector for hard-coded visible strings in TSX (used by i18n.test.ts). */
// Units and symbols that read the same in every language.
const UNIVERSAL = new Set(['kg', 'cm', 'mmHg', 'bpm', '°C', '%', 'SpO2', 'SpO2 (%)', 'IMC', 'BMI', 'OK', 'ID', 'F CFA', 'Hospital ERP', 'Argon2id', 'A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-']);

/** Hard-coded visible strings in a TSX source, as `line: text`. */
export function hardCoded(source: string): string[] {
  const code = source
    .replace(/\{\/\*[\s\S]*?\*\/\}/g, (m) => m.replace(/[^\n]/g, ' ')) // JSX comments
    .replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '))
    .replace(/^\s*\/\/.*$/gm, '');
  const out: string[] = [];
  const lineOf = (i: number) => code.slice(0, i).split('\n').length;
  const push = (i: number, s: string) => {
    const txt = s.replace(/\$\{[^}]*\}/g, ' ').trim(); // template holes are code
    if (!/[A-Za-zÀ-ÿ]{2,}/.test(txt) || UNIVERSAL.has(txt)) return;
    // Upper-case codes (EXM-GLY, TEMP, XOF) read the same in every language.
    if (/^[A-Z0-9][A-Z0-9_/-]*$/.test(txt)) return;
    // Code that happens to sit between ">" and "<" (comparisons, generics).
    if (/^[([.=,;:!]/.test(txt) || /&&|\|\||=>|===|!==|\?\s*'/.test(txt)) return;
    out.push(`${lineOf(i)}: ${txt}`);
  };
  // JSX text: after a tag close (">") up to the next "<" or "{", on one line.
  for (const m of code.matchAll(/(?<![=\-])>(?!=)([^<>{}\n`;]+)(?=[<{])/g)) push(m.index!, m[1]);
  // JSX text after an expression, e.g. "{n} patients<" / "} jours".
  for (const m of code.matchAll(/\}([^<>{}\n`;()=&|?:,'"]*[A-Za-zÀ-ÿ]{2,}[^<>{}\n`;()=&|?:,'"]*)</g)) push(m.index!, m[1]);
  for (const m of code.matchAll(/\b(?:title|placeholder|aria-label|alt|label)="([^"]+)"/g)) push(m.index!, m[1]);
  for (const m of code.matchAll(/\b(?:showSnackbar|confirm|alert|prompt|setError)\(\s*(['"`])((?:(?!\1).)+)\1/g)) push(m.index!, m[2]);
  for (const m of code.matchAll(/\b(?:label|title|placeholder|message|desc|confirmLabel|emptyText):\s*(['"`])((?:(?!\1).)+)\1/g)) push(m.index!, m[2]);
  // Fallback values; lowercase identifiers ('normal', 'cds-blue') are data, not copy.
  for (const m of code.matchAll(/(?:\|\||\?\?)\s*(['"`])((?:(?!\1)[^/])+)\1/g)) if (!/^[a-z0-9_.-]+$/.test(m[2])) push(m.index!, m[2]);
  // String branches of a ternary: "cond ? 'Modifier' : 'Créer'". Only
  // strings with a capital or an accent count; lowercase identifiers
  // ('active', 'tag-blue') and CSS values are not copy.
  for (const m of code.matchAll(/[?:]\s*(['"])((?:(?!\1).)+)\1(?=\s*[:})\]])/g)) {
    const v = m[2];
    if (/[A-ZÀ-ÿ]/.test(v) && !/var\(|\d(px|rem|em|%)|^#/.test(v)) push(m.index!, v);
  }
  return out;
}

