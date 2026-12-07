BEGIN;

-- One account is one doctor, and one serial is one consultation.
-- The ::text cast is on purpose: Prisma reads a partial unique index on plain columns as a one-to-one relation.
CREATE UNIQUE INDEX doctors_one_account ON doctors (tenant_id, (user_id::text)) WHERE user_id IS NOT NULL;
CREATE UNIQUE INDEX encounters_one_per_appointment ON encounters (tenant_id, (appointment_id::text)) WHERE appointment_id IS NOT NULL;

-- A correction is a new draft; there is never more than one draft or one current prescription.
CREATE UNIQUE INDEX prescriptions_one_draft ON prescriptions (tenant_id, (encounter_id::text)) WHERE status = 'draft';
CREATE UNIQUE INDEX prescriptions_one_signed ON prescriptions (tenant_id, (encounter_id::text)) WHERE status = 'signed';
CREATE TRIGGER prescriptions_flow BEFORE UPDATE ON prescriptions FOR EACH ROW
  EXECUTE FUNCTION check_transition('draft>signed','signed>superseded');

-- Who and for whom, as printed on the day of signing. Later profile edits must not change a signed prescription.
ALTER TABLE prescriptions ADD COLUMN signed_header jsonb;

CREATE FUNCTION addenda_need_signed() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM encounters WHERE id = NEW.encounter_id AND status = 'signed') THEN
    RAISE EXCEPTION 'an addendum needs a signed consultation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER encounter_addenda_signed BEFORE INSERT ON encounter_addenda FOR EACH ROW EXECUTE FUNCTION addenda_need_signed();

COMMIT;
