/**
 * Dates, numbers and money follow the language the user picked, and money
 * uses the establishment's currency (Configuration > devise), not a
 * hard-coded XOF.
 */
import { describe, it, expect, afterEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import fs from 'node:fs';
import path from 'node:path';
import { setLocale, intlLocale } from '../i18n';
import { formatMoney, formatDate, useMoney } from '../components/format';
import { BrandingContext } from '../components/BrandingProvider';

afterEach(() => setLocale('fr'));

describe('locale-aware formatting', () => {
  it.each([['fr', 'fr-FR'], ['en', 'en-GB'], ['es', 'es-ES'], ['pt', 'pt-PT']] as const)(
    '%s formats as %s', (l, tag) => { setLocale(l); expect(intlLocale()).toBe(tag); });

  it('money groups digits the way the chosen language does', () => {
    setLocale('en');
    expect(formatMoney(1234567, 'XAF')).toContain('1,234,567');
    setLocale('fr');
    expect(formatMoney(1234567, 'XAF')).toMatch(/1\s234\s567/u);
  });

  it('dates use the chosen language', () => {
    setLocale('pt');
    expect(formatDate(new Date(2026, 11, 29), { month: 'long' })).toBe('dezembro');
    setLocale('en');
    expect(formatDate(new Date(2026, 11, 29), { month: 'long' })).toBe('December');
  });

  it('useMoney uses the establishment currency', () => {
    function Probe() { const money = useMoney(); return <span>{money(1000)}</span>; }
    render(
      <BrandingContext.Provider value={{ branding: { nom_etablissement: 'H', logo_url: null, theme: 'cds-blue', code_pays: 'GN', devise: 'GNF' }, reload: async () => {} }}>
        <Probe />
      </BrandingContext.Provider>,
    );
    expect(screen.getByText(/GNF|FG/)).toBeTruthy();
  });
});

function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === 'test' ? [] : files(p);
    return /\.tsx?$/.test(e.name) ? [p] : [];
  });
}

describe('no hard-coded locale or currency', () => {
  const src = files(path.resolve(__dirname, '..')).filter((f) => !f.endsWith(path.join('i18n', 'index.ts')));
  it("no 'fr-FR' formatting outside i18n", () => {
    expect(src.filter((f) => /'fr-FR'/.test(fs.readFileSync(f, 'utf8'))).map((f) => path.basename(f))).toEqual([]);
  });
  it("no currency: 'XOF' literal", () => {
    expect(src.filter((f) => /currency:\s*'XOF'/.test(fs.readFileSync(f, 'utf8'))).map((f) => path.basename(f))).toEqual([]);
  });
});
