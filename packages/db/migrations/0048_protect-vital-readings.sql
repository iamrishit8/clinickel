SELECT app.protect_tenant_table('public.vital_readings');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.vital_readings
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'id');
--> statement-breakpoint
-- A ledger: what was measured is never rewritten or removed.
REVOKE UPDATE, DELETE ON public.vital_readings FROM clinickel_app;
