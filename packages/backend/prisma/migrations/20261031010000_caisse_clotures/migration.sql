-- Clôture de caisse : comptage physique en fin de journée. Le solde compté
-- devient le report d'ouverture du jour suivant.
CREATE TABLE IF NOT EXISTS clotures_caisse (
  id SERIAL PRIMARY KEY,
  date_cloture DATE NOT NULL DEFAULT CURRENT_DATE,
  report DECIMAL(12,2) NOT NULL DEFAULT 0,
  recettes DECIMAL(12,2) NOT NULL DEFAULT 0,
  depenses DECIMAL(12,2) NOT NULL DEFAULT 0,
  sorties DECIMAL(12,2) NOT NULL DEFAULT 0,
  solde_theorique DECIMAL(12,2) NOT NULL,
  solde_compte DECIMAL(12,2) NOT NULL,
  ecart DECIMAL(12,2) NOT NULL,
  commentaire TEXT,
  created_by INTEGER REFERENCES users(id),
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  facility_id INTEGER REFERENCES facilities(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_clotures_caisse_date ON clotures_caisse(date_cloture);
-- Une seule clôture par jour et par établissement.
CREATE UNIQUE INDEX IF NOT EXISTS uniq_cloture_jour_facility
  ON clotures_caisse (date_cloture, COALESCE(facility_id, 0));
