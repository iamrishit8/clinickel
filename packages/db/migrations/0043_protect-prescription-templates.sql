SELECT app.protect_tenant_table('public.prescription_templates');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.prescription_templates
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'id');
--> statement-breakpoint
-- Taken off the list, never removed.
REVOKE DELETE ON public.prescription_templates FROM clinickel_app;
