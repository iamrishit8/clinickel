SELECT app.protect_tenant_table('public.visit_notes');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.visit_notes
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'clinic_id', 'patient_id', 'membership_id', 'date', 'section');
--> statement-breakpoint
-- A section is emptied, never removed.
REVOKE DELETE ON public.visit_notes FROM clinickel_app;
