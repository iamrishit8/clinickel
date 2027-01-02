SELECT app.protect_tenant_table('public.certificates');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.certificates
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'id');
--> statement-breakpoint
-- What was issued or cancelled is never changed or removed.
REVOKE UPDATE, DELETE ON public.certificates FROM clinickel_app;
--> statement-breakpoint
SELECT app.protect_tenant_table('public.certificate_cancellations');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.certificate_cancellations
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'id');
--> statement-breakpoint
-- What was issued or cancelled is never changed or removed.
REVOKE UPDATE, DELETE ON public.certificate_cancellations FROM clinickel_app;
