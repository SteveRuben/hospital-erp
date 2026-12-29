-- Parity with config/init.ts: everything init.ts creates at boot that no
-- migration created. Found 2026-12-29 by diffing a migrations-only schema
-- against migrations + init.ts on a fresh PostgreSQL 17.
--
-- After this migration, a database built by `prisma migrate deploy` alone has
-- the same schema as one that also went through init.ts, so init.ts can be
-- reduced to seed data.
--
-- Fully idempotent: on init.ts-managed databases (prod) every object below
-- already exists and each statement is a no-op. CREATE INDEX IF NOT EXISTS
-- checks the name before the columns, so it cannot fail on schema drift.

-- 1. PHI columns: TEXT, so AES-256-GCM ciphertext fits (schema.prisma already
--    declares @db.Text; the baseline still had VARCHAR(50/100/20)).
ALTER TABLE patients ALTER COLUMN numero_identite TYPE TEXT;
ALTER TABLE patients ALTER COLUMN contact_urgence_nom TYPE TEXT;
ALTER TABLE patients ALTER COLUMN contact_urgence_telephone TYPE TEXT;

-- 2. Audit hash chain: millisecond-precision created_at. The TS verifier
--    (services/audit-verify.ts) reads created_at back as a JS Date (ms), so
--    the microsecond ::text form of 20260516020000 never verifies.
CREATE OR REPLACE FUNCTION compute_audit_hash()
RETURNS TRIGGER AS $$
DECLARE
  last_hash VARCHAR(64);
BEGIN
  PERFORM pg_advisory_xact_lock(hashtext('audit_log_chain'));
  SELECT hash INTO last_hash
    FROM audit_log
    WHERE hash IS NOT NULL
    ORDER BY id DESC
    LIMIT 1;
  NEW.prev_hash := last_hash;
  NEW.hash := encode(
    digest(
      COALESCE(NEW.user_id::text, '')    || '|' ||
      COALESCE(NEW.action, '')           || '|' ||
      COALESCE(NEW.table_name, '')       || '|' ||
      COALESCE(NEW.record_id::text, '')  || '|' ||
      COALESCE(NEW.details, '')          || '|' ||
      to_char(NEW.created_at, 'YYYY-MM-DD HH24:MI:SS.MS') || '|' ||
      COALESCE(NEW.prev_hash, ''),
      'sha256'
    ),
    'hex'
  );
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- 3. One-time-operation markers for the audit chain (used by init.ts's
--    re-baseline guard).
CREATE TABLE IF NOT EXISTS audit_chain_meta (
  k VARCHAR(50) PRIMARY KEY,
  v TEXT,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- 4. audit_log is write-once (WORM): UPDATE and DELETE are rejected.
CREATE OR REPLACE FUNCTION prevent_audit_modification()
RETURNS TRIGGER AS $$
BEGIN
  RAISE EXCEPTION 'audit_log is immutable: UPDATE and DELETE are not allowed';
  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS audit_log_immutable ON audit_log;
CREATE TRIGGER audit_log_immutable
  BEFORE UPDATE OR DELETE ON audit_log
  FOR EACH ROW EXECUTE FUNCTION prevent_audit_modification();

-- 5. Lookup indexes (patient/date/FK) that only init.ts created.
CREATE INDEX IF NOT EXISTS idx_alertes_patient_active ON alertes (patient_id, active) WHERE (active = true);
CREATE INDEX IF NOT EXISTS idx_allergies_patient_active ON allergies (patient_id, active) WHERE (active = true);
CREATE INDEX IF NOT EXISTS idx_allergies_patient_id ON allergies (patient_id);
CREATE INDEX IF NOT EXISTS idx_audit_log_created ON audit_log (created_at DESC);
CREATE INDEX IF NOT EXISTS idx_audit_log_table_record ON audit_log (table_name, record_id);
CREATE INDEX IF NOT EXISTS idx_audit_log_user_id ON audit_log (user_id);
CREATE INDEX IF NOT EXISTS idx_consultations_date ON consultations (date_consultation DESC);
CREATE INDEX IF NOT EXISTS idx_consultations_medecin_id ON consultations (medecin_id);
CREATE INDEX IF NOT EXISTS idx_consultations_patient_id ON consultations (patient_id);
CREATE INDEX IF NOT EXISTS idx_depenses_annulee ON depenses (annulee) WHERE ((annulee = false) OR (annulee IS NULL));
CREATE INDEX IF NOT EXISTS idx_depenses_date ON depenses (date_depense DESC);
CREATE INDEX IF NOT EXISTS idx_encounters_date ON encounters (date_encounter DESC);
CREATE INDEX IF NOT EXISTS idx_encounters_patient_id ON encounters (patient_id);
CREATE INDEX IF NOT EXISTS idx_examens_date ON examens (date_examen DESC);
CREATE INDEX IF NOT EXISTS idx_examens_patient_id ON examens (patient_id);
CREATE INDEX IF NOT EXISTS idx_facture_lignes_facture_id ON facture_lignes (facture_id);
CREATE INDEX IF NOT EXISTS idx_factures_patient_id ON factures (patient_id);
CREATE INDEX IF NOT EXISTS idx_file_attente_service_id ON file_attente (service_id);
CREATE INDEX IF NOT EXISTS idx_hospitalisations_lit_id ON hospitalisations (lit_id);
CREATE INDEX IF NOT EXISTS idx_hospitalisations_patient_id ON hospitalisations (patient_id);
CREATE INDEX IF NOT EXISTS idx_lits_pavillon_id ON lits (pavillon_id);
CREATE INDEX IF NOT EXISTS idx_notes_patient_id ON notes (patient_id);
CREATE INDEX IF NOT EXISTS idx_observations_concept_id ON observations (concept_id);
CREATE INDEX IF NOT EXISTS idx_observations_date ON observations (date_obs DESC);
CREATE INDEX IF NOT EXISTS idx_observations_encounter_id ON observations (encounter_id);
CREATE INDEX IF NOT EXISTS idx_observations_patient_id ON observations (patient_id);
CREATE INDEX IF NOT EXISTS idx_observations_voided ON observations (voided) WHERE (voided = false);
CREATE INDEX IF NOT EXISTS idx_orders_encounter_id ON orders (encounter_id);
CREATE INDEX IF NOT EXISTS idx_orders_patient_id ON orders (patient_id);
CREATE INDEX IF NOT EXISTS idx_ordonnances_patient_id ON ordonnances (patient_id);
CREATE INDEX IF NOT EXISTS idx_paiements_facture_id ON paiements (facture_id);
CREATE INDEX IF NOT EXISTS idx_pathologies_patient_id ON pathologies (patient_id);
CREATE INDEX IF NOT EXISTS idx_patient_attributions_medecin ON patient_attributions (medecin_user_id, actif);
CREATE INDEX IF NOT EXISTS idx_patients_archived ON patients (archived);
CREATE INDEX IF NOT EXISTS idx_patients_archived_created ON patients (archived, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_patients_nom_prenom ON patients (nom, prenom);
CREATE INDEX IF NOT EXISTS idx_prescriptions_medecin_id ON prescriptions (medecin_id);
CREATE INDEX IF NOT EXISTS idx_prescriptions_patient_id ON prescriptions (patient_id);
CREATE INDEX IF NOT EXISTS idx_recettes_annulee ON recettes (annulee) WHERE ((annulee = false) OR (annulee IS NULL));
CREATE INDEX IF NOT EXISTS idx_recettes_date ON recettes (date_recette DESC);
CREATE INDEX IF NOT EXISTS idx_recettes_patient_id ON recettes (patient_id);
CREATE INDEX IF NOT EXISTS idx_ref_lists_categorie ON reference_lists (categorie, actif);
CREATE INDEX IF NOT EXISTS idx_ref_lists_parent ON reference_lists (parent_code);
CREATE INDEX IF NOT EXISTS idx_rendez_vous_date ON rendez_vous (date_rdv);
CREATE INDEX IF NOT EXISTS idx_rendez_vous_patient_id ON rendez_vous (patient_id);
CREATE INDEX IF NOT EXISTS idx_stock_medicament_id ON stock (medicament_id);
CREATE INDEX IF NOT EXISTS idx_vaccinations_patient_id ON vaccinations (patient_id);
CREATE INDEX IF NOT EXISTS idx_visites_patient_id ON visites (patient_id);
CREATE INDEX IF NOT EXISTS idx_vitaux_patient_id ON vitaux (patient_id);
