SELECT app.protect_tenant_table('public.paper_reading_requests');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.paper_reading_requests
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'id');
--> statement-breakpoint
-- A ledger: what was asked and what was answered are never replaced or removed.
REVOKE UPDATE, DELETE ON public.paper_reading_requests FROM clinickel_app;
--> statement-breakpoint
SELECT app.protect_tenant_table('public.paper_readings');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.paper_readings
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'id');
--> statement-breakpoint
-- A ledger: what was asked and what was answered are never replaced or removed.
REVOKE UPDATE, DELETE ON public.paper_readings FROM clinickel_app;
