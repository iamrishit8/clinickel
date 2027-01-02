SELECT app.protect_tenant_table('public.insurance_policies');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.insurance_policies
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'id');
--> statement-breakpoint
SELECT app.protect_tenant_table('public.claims');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.claims
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'id');
--> statement-breakpoint
SELECT app.protect_tenant_table('public.claim_events');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.claim_events
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'id');
--> statement-breakpoint
SELECT app.protect_tenant_table('public.claim_releases');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.claim_releases
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'id');
--> statement-breakpoint
-- A policy is closed, never removed. A claim and what happened to it are a record.
REVOKE DELETE ON public.insurance_policies FROM clinickel_app;
--> statement-breakpoint
REVOKE UPDATE, DELETE ON public.claims FROM clinickel_app;
--> statement-breakpoint
REVOKE UPDATE, DELETE ON public.claim_events FROM clinickel_app;
--> statement-breakpoint
REVOKE UPDATE, DELETE ON public.claim_releases FROM clinickel_app;
