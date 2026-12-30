-- A request key is claimed before the command runs, and `clinic.create` is what makes
-- the clinic the key belongs to. Checked at commit instead, when both exist.
ALTER TABLE public.idempotency_keys
  ALTER CONSTRAINT idempotency_keys_clinic_id_clinics_id_fk DEFERRABLE INITIALLY DEFERRED;
