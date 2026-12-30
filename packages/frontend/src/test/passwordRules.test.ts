import { describe, it, expect } from 'vitest';
import { passwordRules, passwordValid } from '../lib/passwordRules';

describe('passwordRules (mirror of backend validatePassword)', () => {
  it('requires a special character, as the server does', () => {
    expect(passwordValid('Hospital1')).toBe(false);
    expect(passwordRules('Hospital1').find(r => r.key === 'special')?.ok).toBe(false);
  });
  it('accepts a password the server accepts', () => {
    expect(passwordValid('Hospital1!')).toBe(true);
  });
  it('checks length, upper, lower and digit', () => {
    const r = Object.fromEntries(passwordRules('ab').map(x => [x.key, x.ok]));
    expect(r).toEqual({ length: false, upper: false, lower: true, digit: false, special: false });
  });
});
