/**
 * Facility (site) isolation and chef_pole scoping in the shared patient
 * access layer. Staff tied to a site see that site's patients plus
 * unassigned (legacy) ones; super_admin and staff without a site see all.
 * chef_pole is limited to the patients of their pôle (their service and
 * its sub-services) instead of every patient.
 */
import { describe, it, expect, beforeEach, jest } from '@jest/globals';
import { Prisma } from '@prisma/client';

const mockQueryRaw = jest.fn<(...args: unknown[]) => Promise<unknown[]>>();
jest.unstable_mockModule('../config/db.js', () => ({
  prisma: { $queryRaw: mockQueryRaw },
  query: jest.fn(), pool: {}, getClient: jest.fn(),
  default: { prisma: { $queryRaw: mockQueryRaw } },
}));

const { canAccessPatient, patientAccessScope } = await import('../services/access-control.js');
const { scopePatientWhere, scopeRelationWhere, scopePatientSql, siteScope } = await import('../services/patient-scope.js');

const sqlText = (call: unknown[]) => Prisma.sql(call[0] as TemplateStringsArray, ...(call.slice(1) as Prisma.Sql[])).sql;

beforeEach(() => { mockQueryRaw.mockReset(); });

describe('canAccessPatient — site isolation', () => {
  it('admin of site 1 is refused a patient of site 2', async () => {
    mockQueryRaw.mockResolvedValueOnce([{ facility_id: 2 }]);
    expect(await canAccessPatient({ id: 1, role: 'admin', facilityId: 1 }, 50)).toBe(false);
  });

  it('admin of site 1 reaches a patient of site 1 and an unassigned patient', async () => {
    mockQueryRaw.mockResolvedValueOnce([{ facility_id: 1 }]);
    expect(await canAccessPatient({ id: 1, role: 'reception', facilityId: 1 }, 50)).toBe(true);
    mockQueryRaw.mockResolvedValueOnce([{ facility_id: null }]);
    expect(await canAccessPatient({ id: 1, role: 'reception', facilityId: 1 }, 51)).toBe(true);
  });

  it('medecin of site 1 is refused a site-2 patient before the attribution check', async () => {
    mockQueryRaw.mockResolvedValueOnce([{ facility_id: 2 }]);
    expect(await canAccessPatient({ id: 7, role: 'medecin', facilityId: 1 }, 50)).toBe(false);
    expect(mockQueryRaw).toHaveBeenCalledTimes(1);
  });

  it('super_admin and staff without a site make no site query', async () => {
    expect(await canAccessPatient({ id: 1, role: 'super_admin', facilityId: 1 }, 50)).toBe(true);
    expect(await canAccessPatient({ id: 2, role: 'admin' }, 50)).toBe(true);
    expect(mockQueryRaw).not.toHaveBeenCalled();
  });
});

describe('canAccessPatient — chef_pole', () => {
  it('is no longer unrestricted: no matching care link → refused', async () => {
    mockQueryRaw.mockResolvedValueOnce([]);
    expect(await canAccessPatient({ id: 9, role: 'chef_pole' }, 50)).toBe(false);
    const sql = sqlText(mockQueryRaw.mock.calls[0]);
    expect(sql).toMatch(/WITH RECURSIVE pole/);
    expect(sql).toMatch(/parent_id/);
  });

  it('a care link inside the pôle → allowed', async () => {
    mockQueryRaw.mockResolvedValueOnce([{ ok: 1 }]);
    expect(await canAccessPatient({ id: 9, role: 'chef_pole' }, 50)).toBe(true);
  });
});

describe('patientAccessScope', () => {
  it('admin of a site → facility-only restriction, no id list', async () => {
    expect(await patientAccessScope({ id: 1, role: 'admin', facilityId: 3 })).toEqual({ kind: 'restricted', ids: null, facilityId: 3 });
    expect(mockQueryRaw).not.toHaveBeenCalled();
  });

  it('admin without a site and super_admin → all', async () => {
    expect(await patientAccessScope({ id: 1, role: 'admin' })).toEqual({ kind: 'all' });
    expect(await patientAccessScope({ id: 1, role: 'super_admin', facilityId: 3 })).toEqual({ kind: 'all' });
  });

  it('medecin of a site → id list computed within the site', async () => {
    mockQueryRaw.mockResolvedValueOnce([{ patient_id: 4 }, { patient_id: 8 }]);
    expect(await patientAccessScope({ id: 7, role: 'medecin', facilityId: 3 })).toEqual({ kind: 'restricted', ids: [4, 8], facilityId: 3 });
    expect(sqlText(mockQueryRaw.mock.calls[0])).toMatch(/facility_id/);
  });

  it('chef_pole → id list from the pôle', async () => {
    mockQueryRaw.mockResolvedValueOnce([{ patient_id: 5 }]);
    expect(await patientAccessScope({ id: 9, role: 'chef_pole' })).toEqual({ kind: 'restricted', ids: [5], facilityId: null });
    expect(sqlText(mockQueryRaw.mock.calls[0])).toMatch(/WITH RECURSIVE pole/);
  });

  it('siteScope ignores the per-patient rule but keeps the site', () => {
    expect(siteScope({ id: 7, role: 'medecin', facilityId: 3 })).toEqual({ kind: 'restricted', ids: null, facilityId: 3 });
    expect(siteScope({ id: 7, role: 'medecin' })).toEqual({ kind: 'all' });
  });
});

describe('filter helpers', () => {
  const site = { kind: 'restricted' as const, ids: null, facilityId: 3 };
  const list = { kind: 'restricted' as const, ids: [4, 8], facilityId: null };
  const siteFilter = { OR: [{ facilityId: 3 }, { facilityId: null }] };

  it('scopePatientWhere', () => {
    expect(scopePatientWhere({ kind: 'all' })).toEqual({});
    expect(scopePatientWhere(site)).toEqual({ AND: [siteFilter] });
    expect(scopePatientWhere(list)).toEqual({ AND: [{ id: { in: [4, 8] } }] });
  });

  it('scopeRelationWhere intersects a requested patient id', () => {
    expect(scopeRelationWhere({ kind: 'all' }, 4)).toEqual({ patientId: 4 });
    expect(scopeRelationWhere(list, 4)).toEqual({ patientId: 4 });
    expect(scopeRelationWhere(list, 99)).toEqual({ patientId: -1 });
    expect(scopeRelationWhere(list)).toEqual({ patientId: { in: [4, 8] } });
    expect(scopeRelationWhere(site)).toEqual({ patient: siteFilter });
    expect(scopeRelationWhere(site, 4)).toEqual({ patientId: 4, patient: siteFilter });
  });

  it('scopePatientSql', () => {
    const render = (s: Prisma.Sql) => ({ sql: s.sql, values: s.values });
    expect(render(scopePatientSql({ kind: 'all' }, Prisma.sql`f.patient_id`)).sql).toBe('');
    expect(render(scopePatientSql({ kind: 'restricted', ids: [], facilityId: null }, Prisma.sql`f.patient_id`)).sql).toMatch(/AND FALSE/);
    const l = render(scopePatientSql(list, Prisma.sql`f.patient_id`));
    expect(l.sql).toMatch(/AND f\.patient_id IN \(\?,\?\)/);
    expect(l.values).toEqual([4, 8]);
    const s = render(scopePatientSql(site, Prisma.sql`f.patient_id`));
    expect(s.sql).toMatch(/f\.patient_id IN \(SELECT id FROM patients WHERE facility_id = \? OR facility_id IS NULL\)/);
    expect(s.values).toEqual([3]);
  });
});
