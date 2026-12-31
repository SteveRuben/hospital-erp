-- A doctor cannot have two active appointments starting less than 30 minutes
-- apart. The routes already check this, but two bookings arriving at the same
-- instant both passed the check before either was written.
--
-- A trigger, not an EXCLUDE constraint: a constraint is checked against the
-- rows already there, and a database that already holds a double booking
-- (possible before 2026-12-31) would fail this migration, and with it the
-- server's start. The trigger only judges new bookings, moves, and cancelled
-- appointments made active again; old overlapping rows can still change status.
--
-- The window (30 min, cancelled and no-show ignored) matches findRdvConflict
-- in src/services/medecin-availability.ts.

CREATE OR REPLACE FUNCTION rendez_vous_no_overlap() RETURNS trigger AS $$
DECLARE
  conflit INTEGER;
BEGIN
  IF NEW.medecin_id IS NULL OR NEW.statut::text IN ('annule', 'absent') THEN
    RETURN NEW;
  END IF;
  -- Same doctor, same time, already active: nothing new to judge.
  IF TG_OP = 'UPDATE'
     AND NEW.medecin_id IS NOT DISTINCT FROM OLD.medecin_id
     AND NEW.date_rdv = OLD.date_rdv
     AND OLD.statut::text NOT IN ('annule', 'absent') THEN
    RETURN NEW;
  END IF;

  -- One booking per doctor at a time, until commit: the second one then sees
  -- the first (each statement below takes a fresh snapshot).
  PERFORM pg_advisory_xact_lock(hashtext('rendez_vous.medecin'), NEW.medecin_id);

  SELECT id INTO conflit
    FROM rendez_vous
   WHERE medecin_id = NEW.medecin_id
     AND id <> NEW.id
     AND statut::text NOT IN ('annule', 'absent')
     AND date_rdv > NEW.date_rdv - INTERVAL '30 minutes'
     AND date_rdv < NEW.date_rdv + INTERVAL '30 minutes'
   LIMIT 1;

  IF conflit IS NOT NULL THEN
    RAISE EXCEPTION 'CRENEAU_PRIS: le médecin a déjà le rendez-vous % à ce créneau', conflit
      USING ERRCODE = '23P01';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS rendez_vous_no_overlap ON rendez_vous;
CREATE TRIGGER rendez_vous_no_overlap
  BEFORE INSERT OR UPDATE OF medecin_id, date_rdv, statut ON rendez_vous
  FOR EACH ROW EXECUTE FUNCTION rendez_vous_no_overlap();
