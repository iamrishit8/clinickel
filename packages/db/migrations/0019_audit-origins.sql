ALTER TABLE "audit_log" DROP CONSTRAINT "audit_log_clinic_id_seq";--> statement-breakpoint
DROP INDEX "audit_log_actor";--> statement-breakpoint
DROP INDEX "audit_log_entity";--> statement-breakpoint
DROP INDEX "audit_log_time";--> statement-breakpoint
ALTER TABLE "audit_log" ADD COLUMN "origin" uuid DEFAULT '00000000-0000-0000-0000-000000000000' NOT NULL;--> statement-breakpoint
ALTER TABLE "audit_log" ADD COLUMN "local" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "audit_log" ADD COLUMN "position" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "sync_state" ADD COLUMN "pushed_log" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "sync_state" ADD COLUMN "pulled_log" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
-- Which server this database is, chosen once and written into a function, which needs no table.
-- Audit entries written here carry it. A database restored from a backup must be given a new one,
-- or it would use numbers again.
DO $$
BEGIN
  EXECUTE format(
    'CREATE FUNCTION app.server_id() RETURNS uuid LANGUAGE sql STABLE AS %L',
    format('SELECT %L::uuid', gen_random_uuid())
  );
END
$$;
--> statement-breakpoint
-- What is already there was written here. None of these columns is hashed, so the chain stays whole.
ALTER TABLE public.audit_log NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
UPDATE public.audit_log SET origin = app.server_id(), position = seq;
--> statement-breakpoint
ALTER TABLE public.audit_log FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
-- Each server's entries form their own chain. One received by sync is kept as its origin wrote
-- it, so that the same check finds tampering with it here. Every entry, written or received,
-- takes the next position, under a lock held until commit: a reader that has seen a position has
-- seen all before it.
CREATE OR REPLACE FUNCTION app.chain_audit_entry() RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  previous record;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended(NEW.clinic_id::text, 0));
  SELECT coalesce(max(position), 0) + 1 INTO NEW.position FROM public.audit_log
    WHERE clinic_id = NEW.clinic_id;
  NEW.local := coalesce(current_setting('app.audit_receiving', true), '') <> 'on';
  IF NOT NEW.local THEN RETURN NEW; END IF;
  NEW.origin := app.server_id();
  SELECT seq, hash INTO previous FROM public.audit_log
    WHERE clinic_id = NEW.clinic_id AND origin = NEW.origin ORDER BY seq DESC LIMIT 1;
  NEW.seq := coalesce(previous.seq, 0) + 1;
  NEW.prev_hash := coalesce(previous.hash, '');
  NEW.occurred_at := clock_timestamp();
  NEW.hash := app.audit_hash(NEW);
  RETURN NEW;
END
$$;
--> statement-breakpoint
CREATE INDEX "audit_log_chain" ON "audit_log" USING btree ("clinic_id","origin","seq");--> statement-breakpoint
CREATE INDEX "audit_log_actor" ON "audit_log" USING btree ("clinic_id","actor_id","occurred_at","position");--> statement-breakpoint
CREATE INDEX "audit_log_entity" ON "audit_log" USING btree ("clinic_id","entity_id","occurred_at","position");--> statement-breakpoint
CREATE INDEX "audit_log_time" ON "audit_log" USING btree ("clinic_id","occurred_at","position");--> statement-breakpoint
ALTER TABLE "audit_log" ADD CONSTRAINT "audit_log_clinic_id_position" UNIQUE("clinic_id","position");