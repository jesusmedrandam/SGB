BEGIN;
SET LOCAL lock_timeout='5s';

-- An outcome may lack a pregnancy only when explicitly classified.
ALTER TABLE reproduction_birth
  ALTER COLUMN pregnancy_id DROP NOT NULL,
  ADD COLUMN entry_mode text NOT NULL DEFAULT 'TRACKED',
  ADD COLUMN legacy_event_id uuid UNIQUE,
  ADD CONSTRAINT birth_source CHECK (
    (entry_mode='TRACKED' AND pregnancy_id IS NOT NULL) OR
    (entry_mode IN ('DIRECT','HISTORICAL') AND pregnancy_id IS NULL)),
  ADD CONSTRAINT birth_legacy_source CHECK (legacy_event_id IS NULL OR entry_mode='HISTORICAL');

ALTER TABLE reproduction_loss
  ALTER COLUMN pregnancy_id DROP NOT NULL,
  ADD COLUMN entry_mode text NOT NULL DEFAULT 'TRACKED',
  ADD COLUMN legacy_event_id uuid UNIQUE,
  ADD COLUMN approximate_date boolean NOT NULL DEFAULT false,
  ADD COLUMN loss_cause varchar(240),
  ADD COLUMN estimated_months numeric CHECK (estimated_months BETWEEN 0 AND 10),
  ADD CONSTRAINT loss_source CHECK (
    (entry_mode='TRACKED' AND pregnancy_id IS NOT NULL) OR
    (entry_mode IN ('DIRECT','HISTORICAL') AND pregnancy_id IS NULL)),
  ADD CONSTRAINT loss_legacy_source CHECK (legacy_event_id IS NULL OR entry_mode='HISTORICAL');

-- Retain the original function, also used by heats and pregnancies.
DROP TRIGGER reproduction_birth_scope ON reproduction_birth;
DROP TRIGGER reproduction_loss_scope ON reproduction_loss;
CREATE TRIGGER reproduction_birth_scope BEFORE INSERT ON reproduction_birth
  FOR EACH ROW WHEN (NEW.pregnancy_id IS NOT NULL) EXECUTE FUNCTION validate_reproduction_scope();
CREATE TRIGGER reproduction_loss_scope BEFORE INSERT ON reproduction_loss
  FOR EACH ROW WHEN (NEW.pregnancy_id IS NOT NULL) EXECUTE FUNCTION validate_reproduction_scope();

CREATE FUNCTION validate_outcome_source() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE cow uuid; local_day date;
BEGIN
  IF TG_TABLE_NAME='reproduction_birth' THEN cow:=NEW.mother_id;
  ELSE cow:=NEW.cow_id; END IF;
  IF TG_OP='UPDATE' THEN
    IF (NEW.account_id,NEW.property_id,NEW.pregnancy_id,NEW.entry_mode,NEW.legacy_event_id,NEW.occurred_on)
      IS DISTINCT FROM (OLD.account_id,OLD.property_id,OLD.pregnancy_id,OLD.entry_mode,OLD.legacy_event_id,OLD.occurred_on)
      OR cow IS DISTINCT FROM coalesce(to_jsonb(OLD)->>'mother_id',to_jsonb(OLD)->>'cow_id')::uuid THEN
      RAISE EXCEPTION 'No se puede reasignar el origen, madre o fecha de un desenlace.' USING ERRCODE='23514';
    END IF;
    RETURN NEW;
  END IF;
  SELECT (now() AT TIME ZONE p.timezone)::date INTO local_day
    FROM animal a JOIN property p ON p.id=a.property_id AND p.account_id=a.account_id
    WHERE a.id=cow AND a.account_id=NEW.account_id AND a.property_id=NEW.property_id
      AND a.sex='FEMALE' AND a.record_status='CURRENT'
      AND (NEW.pregnancy_id IS NOT NULL OR (a.availability_status_code='ACTIVE' AND a.transferred_out_at IS NULL))
      AND (a.birth_date IS NULL OR NEW.occurred_on>a.birth_date) FOR UPDATE OF a;
  IF NOT FOUND OR NEW.occurred_on>local_day THEN
    RAISE EXCEPTION 'Madre no disponible o fecha inválida.' USING ERRCODE='23514';
  END IF;
  IF NEW.pregnancy_id IS NULL AND EXISTS (
    SELECT FROM reproduction_pregnancy p WHERE p.cow_id=cow AND p.status='CONFIRMED'
    AND (NEW.entry_mode<>'HISTORICAL' OR coalesce(p.conception_on,p.confirmed_on)<=NEW.occurred_on)) THEN
    RAISE EXCEPTION 'Vincula la preñez confirmada de esta hembra.' USING ERRCODE='23514';
  END IF;
  IF EXISTS (SELECT FROM reproduction_birth b WHERE b.mother_id=cow AND b.occurred_on=NEW.occurred_on)
    OR EXISTS (SELECT FROM reproduction_loss l WHERE l.cow_id=cow AND l.occurred_on=NEW.occurred_on) THEN
    RAISE EXCEPTION 'Ya existe un desenlace en esa fecha para esta hembra.' USING ERRCODE='23505';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER birth_outcome_source BEFORE INSERT OR UPDATE ON reproduction_birth
 FOR EACH ROW EXECUTE FUNCTION validate_outcome_source();
CREATE TRIGGER loss_outcome_source BEFORE INSERT OR UPDATE ON reproduction_loss
 FOR EACH ROW EXECUTE FUNCTION validate_outcome_source();
COMMIT;
