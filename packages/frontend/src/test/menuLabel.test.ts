import { describe, it, expect, afterEach } from 'vitest';
import { setLocale } from '../i18n';
import { menuLabel } from '../components/menuLabel';

afterEach(() => setLocale('fr'));

describe('sidebar labels', () => {
  it('translates a stock label into the chosen language', () => {
    setLocale('en');
    expect(menuLabel('file-attente', "File d'attente")).toBe('Queue');
    expect(menuLabel('dashboard', 'Dashboard')).toBe('Dashboard');
    setLocale('pt');
    expect(menuLabel('garde', 'Prise de garde')).toBe('Passagem de turno');
  });
  it("keeps a name the hospital's admin typed", () => {
    setLocale('en');
    expect(menuLabel('patients', 'Admissions')).toBe('Admissions');
  });
  it('keeps the label when the module has no translation', () => {
    setLocale('en');
    expect(menuLabel('module-inconnu', 'Mon module')).toBe('Mon module');
  });
});
