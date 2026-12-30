SELECT app.protect_tenant_table('public.audit_log');
--> statement-breakpoint
SELECT app.protect_tenant_table('public.outbox_events');
--> statement-breakpoint
SELECT app.protect_tenant_table('public.idempotency_keys');
--> statement-breakpoint
REVOKE UPDATE, DELETE ON public.audit_log FROM clinickel_app;
--> statement-breakpoint
REVOKE DELETE ON public.outbox_events, public.idempotency_keys FROM clinickel_app;
--> statement-breakpoint
-- Everything in an entry except its own hash. The time is hashed as seconds since
-- 1970, so that the result does not depend on a session's time zone.
CREATE FUNCTION app.audit_hash(entry public.audit_log) RETURNS text
LANGUAGE sql STABLE
AS $$
  SELECT encode(sha256(convert_to(jsonb_build_array(
    entry.clinic_id, entry.seq, entry.id, extract(epoch FROM entry.occurred_at),
    entry.actor_kind, entry.actor_id, entry.action, entry.entity_type, entry.entity_id,
    entry.before_data, entry.after_data, entry.request_id, entry.prev_hash
  )::text, 'UTF8')), 'hex')
$$;
--> statement-breakpoint
-- Numbers each clinic's entries and chains each to the one before, so that a changed
-- or removed entry shows. The lock makes writers of one clinic take turns.
CREATE FUNCTION app.chain_audit_entry() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  previous record;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.clinic_id::text, 0));
  SELECT seq, hash INTO previous FROM public.audit_log
    WHERE clinic_id = NEW.clinic_id ORDER BY seq DESC LIMIT 1;
  NEW.seq := coalesce(previous.seq, 0) + 1;
  NEW.prev_hash := coalesce(previous.hash, '');
  NEW.occurred_at := clock_timestamp();
  NEW.hash := app.audit_hash(NEW);
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE TRIGGER audit_log_chain BEFORE INSERT ON public.audit_log
FOR EACH ROW EXECUTE FUNCTION app.chain_audit_entry();
