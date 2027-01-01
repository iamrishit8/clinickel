SELECT app.protect_tenant_table('public.appointments');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.appointments
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'id');
--> statement-breakpoint
-- An appointment is cancelled, never removed.
REVOKE DELETE ON public.appointments FROM clinickel_app;
