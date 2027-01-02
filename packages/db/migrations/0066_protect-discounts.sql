SELECT app.protect_tenant_table('public.discount_limits');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.discount_limits
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'clinic_id', 'role');
--> statement-breakpoint
SELECT app.protect_tenant_table('public.discount_requests');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.discount_requests
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'id');
--> statement-breakpoint
SELECT app.protect_tenant_table('public.discount_decisions');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.discount_decisions
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'id');
--> statement-breakpoint
-- What was asked and what the owner answered are only ever added.
REVOKE UPDATE, DELETE ON public.discount_requests FROM clinickel_app;
--> statement-breakpoint
REVOKE UPDATE, DELETE ON public.discount_decisions FROM clinickel_app;
