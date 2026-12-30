import { describe, it, expect } from 'vitest';
import { patientAge } from '../lib/patientAge';

const NOW = new Date('2026-12-30T10:00:00');

describe('patientAge', () => {
  it('reads the camelCase birth date the API sends', () => {
    expect(patientAge({ dateNaissance: '1990-06-15' }, NOW)).toBe(36);
  });
  it('also reads snake_case', () => {
    expect(patientAge({ date_naissance: '1990-12-31' }, NOW)).toBe(35); // birthday tomorrow
  });
  it('falls back to the estimated age, either spelling', () => {
    expect(patientAge({ ageEstime: 40 }, NOW)).toBe(40);
    expect(patientAge({ age_estime: 7 }, NOW)).toBe(7);
  });
  it('is null when nothing is known', () => {
    expect(patientAge({}, NOW)).toBeNull();
  });
});
