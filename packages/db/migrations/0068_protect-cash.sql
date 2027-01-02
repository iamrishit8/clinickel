SELECT app.protect_tenant_table('public.cash_openings');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.cash_openings
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'id');
--> statement-breakpoint
SELECT app.protect_tenant_table('public.cash_counts');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.cash_counts
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'id');
--> statement-breakpoint
-- Openings and counts are only ever added.
REVOKE UPDATE, DELETE ON public.cash_openings FROM clinickel_app;
--> statement-breakpoint
REVOKE UPDATE, DELETE ON public.cash_counts FROM clinickel_app;
