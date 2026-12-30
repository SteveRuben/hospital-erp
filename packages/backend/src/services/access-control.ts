/**
 * Access control service
 * Centralizes authorization checks beyond simple role-gates.
 *
 * Two independent limits, both enforced here:
 *
 * 1. Site (facility). Staff tied to a site (users.facility_id) only reach
 *    that site's patients, plus patients with no site (records created
 *    before sites existed). super_admin and staff without a site are not
 *    site-limited. Hospitals are separate deployments (docs/
 *    ARCHITECTURE_MULTI_HOPITAL.md); sites are units of one hospital.
 *
 * 2. Care relationship, for RESTRICTED_ROLES only (medecin, infirmier,
 *    chef_pole): attribution, own consultation, chef de service, suppléant,
 *    same-unit attendance and, for chef_pole, any care in their pôle (their
 *    service and its sub-services).
 *
 * patientAccessScope returns { kind: 'all' } or { kind: 'restricted', ids,
 * facilityId }: ids null = no per-patient limit, facilityId null = no site
 * limit. Apply it with scopePatientWhere / scopeRelationWhere /
 * scopePatientSql rather than by hand, so both limits are always applied.
 */

import { Prisma } from '@prisma/client';
import { prisma } from '../config/db.js';

export interface AccessUser {
  id: number;
  role: string;
  facilityId?: number | null;
}

import { userSite, type PatientAccessScope } from './patient-scope.js';
export type { PatientAccessScope } from './patient-scope.js';
export { scopePatientWhere, addPatientScope, scopeRelationWhere, scopePatientSql, siteScope } from './patient-scope.js';

// Roles that participate in patient-level filtering. Anyone outside
// this set is treated as full-access within their site (admin,
// comptable, etc.). Adding a new role to UserRole that should be
// patient-scoped means adding it here too — otherwise the role bypasses
// HIPAA filtering silently.
const RESTRICTED_ROLES = new Set(['medecin', 'infirmier', 'chef_pole']);

// pôle = the chef_pole's own service and every service below it. Empty
// for any other role, so the clauses that use it match nothing for them.
const poleCte = (userId: number) => Prisma.sql`
  WITH RECURSIVE pole(id) AS (
    SELECT service_id FROM users
      WHERE id = ${userId} AND role::text = 'chef_pole' AND service_id IS NOT NULL
    UNION
    SELECT s.id FROM services s JOIN pole ON s.parent_id = pole.id
  )`;

/**
 * Returns true if the given user can access the given patient's record.
 * First the site: a patient of another site is refused. Then, for roles in
 * RESTRICTED_ROLES, one of:
 *   1. an explicit patient_attribution,
 *   2. a personal consultation with the patient,
 *   3. being chef médecin of a service the patient was consulted in,
 *   4. being the suppléant of a (currently suspended) medecin in (1)/(2)/(3),
 *   5. having an active visite/hospitalisation for the patient in the
 *      user's own service (= "patient is in my unit right now"),
 *   6. chef_pole: a consultation, visite, hospitalisation or rendez-vous
 *      in a service of their pôle.
 * Any other role is allowed within its site.
 */
export async function canAccessPatient(user: AccessUser, patientId: number): Promise<boolean> {
  const site = userSite(user);
  if (site !== null) {
    const rows = await prisma.$queryRaw<Array<{ facility_id: number | null }>>`
      SELECT facility_id FROM patients WHERE id = ${patientId}
    `;
    // A missing patient is left to the route (404); there is nothing to leak.
    if (rows.length > 0 && rows[0].facility_id !== null && rows[0].facility_id !== site) return false;
  }

  if (!RESTRICTED_ROLES.has(user.role)) return true;

  const rows = await prisma.$queryRaw<Array<{ ok: number }>>`
    ${poleCte(user.id)}
    -- 1. Direct attribution.
    SELECT 1 AS ok FROM patient_attributions
      WHERE medecin_user_id = ${user.id} AND patient_id = ${patientId} AND actif = TRUE
    UNION ALL
    -- 2. The user's own consultation history with this patient.
    SELECT 1 AS ok FROM consultations
      WHERE medecin_id = ${user.id} AND patient_id = ${patientId}
    UNION ALL
    -- 3. Chef médecin: the patient was consulted in a service the user heads.
    SELECT 1 AS ok FROM consultations c
      JOIN services s ON c.service_id = s.id
      WHERE s.chef_medecin_user_id = ${user.id} AND c.patient_id = ${patientId}
    UNION ALL
    -- 4. Suppléant — only active while the titular medecin is suspended.
    SELECT 1 AS ok FROM consultations c
      JOIN users m ON c.medecin_id = m.id
      WHERE m.suppleant_user_id = ${user.id} AND m.suspended = TRUE
        AND c.patient_id = ${patientId}
    UNION ALL
    -- 5. Same-unit attendance: patient is currently in the user's service
    --    (active visite or active hospitalisation). When the patient is
    --    discharged, this clause stops matching automatically.
    SELECT 1 AS ok FROM visites v
      JOIN users u ON u.id = ${user.id}
      WHERE v.service_id = u.service_id
        AND v.statut = 'active'::"VisiteStatut"
        AND v.patient_id = ${patientId}
    UNION ALL
    SELECT 1 AS ok FROM hospitalisations h
      JOIN users u ON u.id = ${user.id}
      WHERE h.service_id = u.service_id
        AND h.statut = 'active'::"HospitalisationStatut"
        AND h.patient_id = ${patientId}
    UNION ALL
    -- 6. chef_pole: any care in a service of the pôle.
    SELECT 1 AS ok FROM consultations c WHERE c.service_id IN (SELECT id FROM pole) AND c.patient_id = ${patientId}
    UNION ALL
    SELECT 1 AS ok FROM visites v WHERE v.service_id IN (SELECT id FROM pole) AND v.patient_id = ${patientId}
    UNION ALL
    SELECT 1 AS ok FROM hospitalisations h WHERE h.service_id IN (SELECT id FROM pole) AND h.patient_id = ${patientId}
    UNION ALL
    SELECT 1 AS ok FROM rendez_vous r WHERE r.service_id IN (SELECT id FROM pole) AND r.patient_id = ${patientId}
    LIMIT 1
  `;

  return rows.length > 0;
}

/**
 * HIPAA "Minimum Necessary" (§164.502(b)): the list/search counterpart of
 * canAccessPatient. Apply the result with the scope* helpers below.
 */
export async function patientAccessScope(user: AccessUser): Promise<PatientAccessScope> {
  const facilityId = userSite(user);
  if (!RESTRICTED_ROLES.has(user.role)) {
    return facilityId === null ? { kind: 'all' } : { kind: 'restricted', ids: null, facilityId };
  }

  const siteFilter = facilityId === null
    ? Prisma.empty
    : Prisma.sql`AND patient_id IN (SELECT id FROM patients WHERE facility_id = ${facilityId} OR facility_id IS NULL)`;

  // Mirrors canAccessPatient's clauses. DISTINCT collapses overlap. The
  // empty result is "no patients" — the safe HIPAA default.
  const rows = await prisma.$queryRaw<Array<{ patient_id: number }>>`
    ${poleCte(user.id)}
    SELECT DISTINCT patient_id FROM (
      SELECT patient_id FROM patient_attributions
        WHERE medecin_user_id = ${user.id} AND actif = TRUE AND patient_id IS NOT NULL
      UNION
      SELECT patient_id FROM consultations
        WHERE medecin_id = ${user.id}
      UNION
      SELECT c.patient_id FROM consultations c
        JOIN services s ON c.service_id = s.id
        WHERE s.chef_medecin_user_id = ${user.id}
      UNION
      SELECT c.patient_id FROM consultations c
        JOIN users m ON c.medecin_id = m.id
        WHERE m.suppleant_user_id = ${user.id} AND m.suspended = TRUE
      UNION
      SELECT v.patient_id FROM visites v
        JOIN users u ON u.id = ${user.id}
        WHERE v.service_id = u.service_id
          AND v.statut = 'active'::"VisiteStatut"
      UNION
      SELECT h.patient_id FROM hospitalisations h
        JOIN users u ON u.id = ${user.id}
        WHERE h.service_id = u.service_id
          AND h.statut = 'active'::"HospitalisationStatut"
      UNION
      SELECT patient_id FROM consultations WHERE service_id IN (SELECT id FROM pole)
      UNION
      SELECT patient_id FROM visites WHERE service_id IN (SELECT id FROM pole)
      UNION
      SELECT patient_id FROM hospitalisations WHERE service_id IN (SELECT id FROM pole)
      UNION
      SELECT patient_id FROM rendez_vous WHERE service_id IN (SELECT id FROM pole)
    ) t
    WHERE patient_id IS NOT NULL ${siteFilter}
  `;

  return { kind: 'restricted', ids: rows.map(r => r.patient_id), facilityId };
}

export default { canAccessPatient, patientAccessScope };
