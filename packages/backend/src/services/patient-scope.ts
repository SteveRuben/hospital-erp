/**
 * Pure filters that apply a PatientAccessScope (from access-control.ts) to
 * a query. No database access here, so tests that mock access-control keep
 * the real filters.
 */
import { Prisma } from '@prisma/client';

/** ids null = no per-patient limit; facilityId null = no site limit. */
export type PatientAccessScope =
  | { kind: 'all' }
  | { kind: 'restricted'; ids: number[] | null; facilityId: number | null };

/** The site a user is limited to, or null (super_admin, or no site). */
export function userSite(user: { id?: number; role: string; facilityId?: number | null }): number | null {
  if (user.role === 'super_admin') return null;
  return typeof user.facilityId === 'number' && user.facilityId > 0 ? user.facilityId : null;
}

/** Site limit only, without the per-patient care rule (patient lookup for ordering). */
export function siteScope(user: { id?: number; role: string; facilityId?: number | null }): PatientAccessScope {
  const facilityId = userSite(user);
  return facilityId === null ? { kind: 'all' } : { kind: 'restricted', ids: null, facilityId };
}

const siteWhere = (facilityId: number): Prisma.PatientWhereInput => ({ OR: [{ facilityId }, { facilityId: null }] });

/** Filter for queries on the patients table itself. Spread into AND-safe position. */
export function scopePatientWhere(scope: PatientAccessScope): Prisma.PatientWhereInput {
  if (scope.kind === 'all') return {};
  const and: Prisma.PatientWhereInput[] = [];
  if (scope.ids !== null) and.push({ id: { in: scope.ids } });
  if (scope.facilityId !== null) and.push(siteWhere(scope.facilityId));
  return { AND: and };
}

/** Adds the scope to an existing patients-table filter, keeping its own AND/OR. */
export function addPatientScope(where: Prisma.PatientWhereInput, scope: PatientAccessScope): void {
  const extra = scopePatientWhere(scope).AND as Prisma.PatientWhereInput[] | undefined;
  if (!extra?.length) return;
  const own = where.AND === undefined ? [] : Array.isArray(where.AND) ? where.AND : [where.AND];
  where.AND = [...own, ...extra];
}

/**
 * Filter for tables with a patientId column and a `patient` relation.
 * A requested patient outside the id list becomes -1 (empty result).
 */
export function scopeRelationWhere(scope: PatientAccessScope, requested?: number): { patientId?: number | { in: number[] }; patient?: Prisma.PatientWhereInput } {
  const out: { patientId?: number | { in: number[] }; patient?: Prisma.PatientWhereInput } = {};
  if (requested !== undefined) out.patientId = requested;
  if (scope.kind === 'all') return out;
  if (scope.ids !== null) {
    out.patientId = requested !== undefined ? (scope.ids.includes(requested) ? requested : -1) : { in: scope.ids };
  }
  if (scope.facilityId !== null) out.patient = siteWhere(scope.facilityId);
  return out;
}

/** Raw-SQL fragment, starting with AND, for a patient id column. */
export function scopePatientSql(scope: PatientAccessScope, column: Prisma.Sql): Prisma.Sql {
  if (scope.kind === 'all') return Prisma.empty;
  const parts: Prisma.Sql[] = [];
  if (scope.ids !== null) {
    parts.push(scope.ids.length === 0 ? Prisma.sql`AND FALSE` : Prisma.sql`AND ${column} IN (${Prisma.join(scope.ids)})`);
  }
  if (scope.facilityId !== null) {
    parts.push(Prisma.sql`AND ${column} IN (SELECT id FROM patients WHERE facility_id = ${scope.facilityId} OR facility_id IS NULL)`);
  }
  return parts.length ? Prisma.join(parts, ' ') : Prisma.empty;
}
