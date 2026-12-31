-- One writer of the change log at a time for each clinic, held until commit, so that entries are
-- numbered in the order they become visible and a reader that has seen one has seen all before it.
CREATE FUNCTION app.record_sync_change(
  clinic uuid, changed_table text, changed_key jsonb, is_deleted boolean,
  at timestamptz, made_here boolean
) RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(clinic::text, 2));
  INSERT INTO public.sync_changes AS c
    (clinic_id, table_name, row_key, seq, deleted, changed_at, local)
  VALUES (
    clinic, changed_table, changed_key,
    (SELECT coalesce(max(seq), 0) + 1 FROM public.sync_changes WHERE clinic_id = clinic),
    is_deleted, at, made_here
  )
  ON CONFLICT (clinic_id, table_name, row_key) DO UPDATE SET
    seq = excluded.seq,
    deleted = excluded.deleted,
    local = excluded.local,
    -- A change made here is later than the one it was made over, whatever the two clocks say.
    changed_at = CASE WHEN excluded.local
      THEN greatest(excluded.changed_at, c.changed_at + interval '1 microsecond')
      ELSE excluded.changed_at END;
END
$$;
--> statement-breakpoint
CREATE FUNCTION app.sync_key(record jsonb, columns text[]) RETURNS jsonb
LANGUAGE sql IMMUTABLE
AS $$ SELECT jsonb_object_agg(name, record -> name) FROM unnest(columns) AS name $$;
--> statement-breakpoint
-- Arguments: the tenant column, then the columns that name a record on every server.
CREATE FUNCTION app.log_sync_change() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  old_row jsonb;
  new_row jsonb;
  columns text[] := TG_ARGV[1:];
BEGIN
  -- Received changes are logged by sync itself, with the time they were made.
  IF coalesce(current_setting('app.sync_applying', true), '') = 'on' THEN RETURN NULL; END IF;
  IF TG_OP <> 'INSERT' THEN old_row := to_jsonb(OLD); END IF;
  IF TG_OP <> 'DELETE' THEN new_row := to_jsonb(NEW); END IF;
  IF old_row = new_row THEN RETURN NULL; END IF;
  IF old_row IS NOT NULL AND (
    new_row IS NULL OR app.sync_key(old_row, columns) <> app.sync_key(new_row, columns)
  ) THEN
    PERFORM app.record_sync_change((old_row ->> TG_ARGV[0])::uuid, TG_TABLE_NAME,
      app.sync_key(old_row, columns), true, clock_timestamp(), true);
  END IF;
  IF new_row IS NOT NULL THEN
    PERFORM app.record_sync_change((new_row ->> TG_ARGV[0])::uuid, TG_TABLE_NAME,
      app.sync_key(new_row, columns), false, clock_timestamp(), true);
  END IF;
  RETURN NULL;
END
$$;
--> statement-breakpoint
-- Log what is already there. A migration sets no clinic, so protection is eased while reading.
--> statement-breakpoint
ALTER TABLE public.clinics NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
INSERT INTO public.sync_changes (clinic_id, table_name, row_key, seq, deleted, changed_at, local)
SELECT t.id, 'clinics', app.sync_key(to_jsonb(t), array['id']),
  (SELECT coalesce(max(seq), 0) FROM public.sync_changes c WHERE c.clinic_id = t.id)
    + row_number() OVER (PARTITION BY t.id),
  false, t.updated_at, true
FROM public.clinics t;
--> statement-breakpoint
ALTER TABLE public.clinics FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.branches NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
INSERT INTO public.sync_changes (clinic_id, table_name, row_key, seq, deleted, changed_at, local)
SELECT t.clinic_id, 'branches', app.sync_key(to_jsonb(t), array['id']),
  (SELECT coalesce(max(seq), 0) FROM public.sync_changes c WHERE c.clinic_id = t.clinic_id)
    + row_number() OVER (PARTITION BY t.clinic_id),
  false, t.updated_at, true
FROM public.branches t;
--> statement-breakpoint
ALTER TABLE public.branches FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.memberships NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
INSERT INTO public.sync_changes (clinic_id, table_name, row_key, seq, deleted, changed_at, local)
SELECT t.clinic_id, 'memberships', app.sync_key(to_jsonb(t), array['id']),
  (SELECT coalesce(max(seq), 0) FROM public.sync_changes c WHERE c.clinic_id = t.clinic_id)
    + row_number() OVER (PARTITION BY t.clinic_id),
  false, t.updated_at, true
FROM public.memberships t;
--> statement-breakpoint
ALTER TABLE public.memberships FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.membership_branches NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
INSERT INTO public.sync_changes (clinic_id, table_name, row_key, seq, deleted, changed_at, local)
SELECT t.clinic_id, 'membership_branches', app.sync_key(to_jsonb(t), array['clinic_id', 'membership_id', 'branch_id']),
  (SELECT coalesce(max(seq), 0) FROM public.sync_changes c WHERE c.clinic_id = t.clinic_id)
    + row_number() OVER (PARTITION BY t.clinic_id),
  false, now(), true
FROM public.membership_branches t;
--> statement-breakpoint
ALTER TABLE public.membership_branches FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.patients NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
INSERT INTO public.sync_changes (clinic_id, table_name, row_key, seq, deleted, changed_at, local)
SELECT t.clinic_id, 'patients', app.sync_key(to_jsonb(t), array['id']),
  (SELECT coalesce(max(seq), 0) FROM public.sync_changes c WHERE c.clinic_id = t.clinic_id)
    + row_number() OVER (PARTITION BY t.clinic_id),
  false, t.updated_at, true
FROM public.patients t;
--> statement-breakpoint
ALTER TABLE public.patients FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.consent_events NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
INSERT INTO public.sync_changes (clinic_id, table_name, row_key, seq, deleted, changed_at, local)
SELECT t.clinic_id, 'consent_events', app.sync_key(to_jsonb(t), array['id']),
  (SELECT coalesce(max(seq), 0) FROM public.sync_changes c WHERE c.clinic_id = t.clinic_id)
    + row_number() OVER (PARTITION BY t.clinic_id),
  false, t.updated_at, true
FROM public.consent_events t;
--> statement-breakpoint
ALTER TABLE public.consent_events FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.opening_periods NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
INSERT INTO public.sync_changes (clinic_id, table_name, row_key, seq, deleted, changed_at, local)
SELECT t.clinic_id, 'opening_periods', app.sync_key(to_jsonb(t), array['clinic_id', 'branch_id', 'day', 'opens']),
  (SELECT coalesce(max(seq), 0) FROM public.sync_changes c WHERE c.clinic_id = t.clinic_id)
    + row_number() OVER (PARTITION BY t.clinic_id),
  false, t.updated_at, true
FROM public.opening_periods t;
--> statement-breakpoint
ALTER TABLE public.opening_periods FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.doctor_profiles NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
INSERT INTO public.sync_changes (clinic_id, table_name, row_key, seq, deleted, changed_at, local)
SELECT t.clinic_id, 'doctor_profiles', app.sync_key(to_jsonb(t), array['clinic_id', 'membership_id']),
  (SELECT coalesce(max(seq), 0) FROM public.sync_changes c WHERE c.clinic_id = t.clinic_id)
    + row_number() OVER (PARTITION BY t.clinic_id),
  false, t.updated_at, true
FROM public.doctor_profiles t;
--> statement-breakpoint
ALTER TABLE public.doctor_profiles FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.letterheads NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
INSERT INTO public.sync_changes (clinic_id, table_name, row_key, seq, deleted, changed_at, local)
SELECT t.clinic_id, 'letterheads', app.sync_key(to_jsonb(t), array['clinic_id']),
  (SELECT coalesce(max(seq), 0) FROM public.sync_changes c WHERE c.clinic_id = t.clinic_id)
    + row_number() OVER (PARTITION BY t.clinic_id),
  false, t.updated_at, true
FROM public.letterheads t;
--> statement-breakpoint
ALTER TABLE public.letterheads FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.clinics
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('id', 'id');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.branches
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'id');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.memberships
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'id');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.membership_branches
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'clinic_id', 'membership_id', 'branch_id');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.patients
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'id');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.consent_events
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'id');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.opening_periods
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'clinic_id', 'branch_id', 'day', 'opens');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.doctor_profiles
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'clinic_id', 'membership_id');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.letterheads
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'clinic_id');
--> statement-breakpoint
SELECT app.protect_tenant_table('public.sync_changes');
--> statement-breakpoint
SELECT app.protect_tenant_table('public.sync_held');
--> statement-breakpoint
SELECT app.protect_tenant_table('public.sync_state');
--> statement-breakpoint
SELECT app.protect_tenant_table('public.sync_hubs');
--> statement-breakpoint
REVOKE DELETE ON public.sync_changes, public.sync_hubs FROM clinickel_app;
