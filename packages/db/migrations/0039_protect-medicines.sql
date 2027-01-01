SELECT app.protect_tenant_table('public.medicines');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.medicines
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'id');
--> statement-breakpoint
-- Taken off the list, never removed.
REVOKE DELETE ON public.medicines FROM clinickel_app;
