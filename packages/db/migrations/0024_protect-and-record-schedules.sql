SELECT app.protect_tenant_table('public.doctor_schedules');
--> statement-breakpoint
SELECT app.protect_tenant_table('public.holidays');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.doctor_schedules
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'clinic_id', 'membership_id', 'branch_id');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.holidays
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'id');
--> statement-breakpoint
-- A holiday is cancelled, never removed.
REVOKE DELETE ON public.holidays, public.doctor_schedules FROM clinickel_app;
