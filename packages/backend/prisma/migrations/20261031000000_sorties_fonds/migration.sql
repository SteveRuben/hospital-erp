-- Sorties de fonds depuis la caisse (remise au directeur, versement en banque,
-- avance...). Distinct de `depenses` : c'est un mouvement d'espèces qui réduit
-- le solde de caisse sans constituer une charge dans le bilan.
CREATE TABLE IF NOT EXISTS sorties_fonds (
  id SERIAL PRIMARY KEY,
  montant DECIMAL(12,2) NOT NULL,
  motif VARCHAR(100) NOT NULL,
  beneficiaire VARCHAR(150),
  description TEXT,
  date_sortie DATE NOT NULL DEFAULT CURRENT_DATE,
  annulee BOOLEAN DEFAULT FALSE,
  date_annulation TIMESTAMP,
  annulee_par INTEGER REFERENCES users(id),
  created_by INTEGER REFERENCES users(id),
  -- Si la sortie constitue une charge, la dépense liée (comptée au bilan et
  -- déjà déduite de la caisse via `depenses` : la sortie n'est donc pas
  -- re-déduite pour éviter un double comptage).
  depense_id INTEGER REFERENCES depenses(id),
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  facility_id INTEGER REFERENCES facilities(id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS idx_sorties_fonds_date ON sorties_fonds(date_sortie);
CREATE INDEX IF NOT EXISTS idx_sorties_fonds_facility_id ON sorties_fonds(facility_id);
