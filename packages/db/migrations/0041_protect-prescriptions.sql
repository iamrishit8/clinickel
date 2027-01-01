SELECT app.protect_tenant_table('public.prescriptions');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.prescriptions
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'clinic_id', 'patient_id', 'membership_id', 'date');
--> statement-breakpoint
-- A prescription is emptied, never removed.
REVOKE DELETE ON public.prescriptions FROM clinickel_app;
