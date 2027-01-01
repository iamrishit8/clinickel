SELECT app.protect_tenant_table('public.clinical_entries');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.clinical_entries
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'id');
--> statement-breakpoint
-- A ledger: what was recorded about a patient is never rewritten or removed.
REVOKE UPDATE, DELETE ON public.clinical_entries FROM clinickel_app;
