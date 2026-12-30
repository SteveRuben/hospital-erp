import { describe, it, expect } from 'vitest';
import { assurancePayload } from '../lib/assurancePayload';

const base = { nom: ' Mutuelle Nord ', code: 'MN', contact: 'x@y.cm', taux_defaut: '70', actif: true };

describe('assurancePayload', () => {
  it('keeps a 0 % default rate (it used to become 70 %)', () => {
    expect(assurancePayload({ ...base, taux_defaut: '0' }, false).taux_defaut).toBe(0);
  });
  it('an emptied code or contact clears it on edit', () => {
    const p = assurancePayload({ ...base, code: '  ', contact: '' }, true);
    expect(p.code).toBeNull();
    expect(p.contact).toBeNull();
    expect(p).toHaveProperty('actif', true);
  });
  it('trims the name and leaves actif out on create', () => {
    const p = assurancePayload(base, false);
    expect(p.nom).toBe('Mutuelle Nord');
    expect(p).not.toHaveProperty('actif');
  });
  it('an empty rate falls back to 70 %', () => {
    expect(assurancePayload({ ...base, taux_defaut: '' }, false).taux_defaut).toBe(70);
  });
});
