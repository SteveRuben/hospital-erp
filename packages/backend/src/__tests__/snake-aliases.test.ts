/**
 * Every JSON response carries snake_case names. Prisma returns camelCase
 * (dateNaissance), the screens read snake_case (date_naissance): routes
 * that forgot a hand-written copy showed blank fields or "Invalid Date".
 */
import { describe, it, expect, jest } from '@jest/globals';
import { Prisma } from '@prisma/client';

const { withSnakeAliases, toSnake } = await import('../middleware/snake-aliases.js');

describe('toSnake', () => {
  it('converts camelCase and leaves snake_case alone', () => {
    expect(toSnake('dateNaissance')).toBe('date_naissance');
    expect(toSnake('numeroIdentite')).toBe('numero_identite');
    expect(toSnake('date_naissance')).toBe('date_naissance');
    expect(toSnake('_count')).toBe('_count');
    expect(toSnake('id')).toBe('id');
  });
});

describe('withSnakeAliases', () => {
  it('adds the snake_case name next to the camelCase one', () => {
    expect(withSnakeAliases({ id: 1, dateNaissance: '1990-01-01' })).toEqual({ id: 1, dateNaissance: '1990-01-01', date_naissance: '1990-01-01' });
  });

  it('goes into nested objects and arrays', () => {
    const out = withSnakeAliases([{ patient: { ageEstime: 30 }, lignes: [{ prixUnitaire: 5 }] }]) as any;
    expect(out[0].patient.age_estime).toBe(30);
    expect(out[0].lignes[0].prix_unitaire).toBe(5);
  });

  it('never overwrites a snake_case field the route set itself', () => {
    expect(withSnakeAliases({ medecinId: 2, medecin_id: 99 })).toEqual({ medecinId: 2, medecin_id: 99 });
  });

  it('leaves dates, money and null untouched', () => {
    const d = new Date('2026-12-31T10:00:00Z');
    const money = new Prisma.Decimal('5000.50');
    const out = withSnakeAliases({ createdAt: d, montantTotal: money, notes: null }) as any;
    expect(out.created_at).toBe(d);
    expect(out.montant_total).toBe(money);
    expect(out.notes).toBeNull();
    expect(JSON.parse(JSON.stringify(out)).montant_total).toBe('5000.5');
  });

  it('does not change the object the route holds', () => {
    const row = { dateRdv: 'x' };
    withSnakeAliases(row);
    expect(row).toEqual({ dateRdv: 'x' });
  });
});

describe('on the wire', () => {
  jest.unstable_mockModule('../config/db.js', () => ({ prisma: {}, default: { prisma: {} } }));
  it('applies to /api responses but not to FHIR', async () => {
    const express = (await import('express')).default;
    const { snakeAliases } = await import('../middleware/snake-aliases.js');
    const { default: request } = await import('supertest');
    const app = express();
    app.use(snakeAliases);
    app.get('/api/x', (_req, res) => { res.json({ dateNaissance: '1990-01-01' }); });
    app.get('/api/fhir/Patient/1', (_req, res) => { res.json({ resourceType: 'Patient', birthDate: '1990-01-01' }); });
    expect((await request(app).get('/api/x')).body).toEqual({ dateNaissance: '1990-01-01', date_naissance: '1990-01-01' });
    expect((await request(app).get('/api/fhir/Patient/1')).body).toEqual({ resourceType: 'Patient', birthDate: '1990-01-01' });
  });
});
