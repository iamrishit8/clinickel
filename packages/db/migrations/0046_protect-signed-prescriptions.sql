SELECT app.protect_tenant_table('public.signed_prescriptions');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.signed_prescriptions
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'id');
--> statement-breakpoint
-- What was signed is never changed or removed.
REVOKE UPDATE, DELETE ON public.signed_prescriptions FROM clinickel_app;
