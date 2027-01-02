SELECT app.protect_tenant_table('public.upi_accounts');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.upi_accounts
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'clinic_id', 'branch_id');
--> statement-breakpoint
SELECT app.protect_tenant_table('public.payments');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.payments
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'id');
--> statement-breakpoint
SELECT app.protect_tenant_table('public.advance_uses');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.advance_uses
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'id');
--> statement-breakpoint
SELECT app.protect_tenant_table('public.payment_checks');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.payment_checks
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'id');
--> statement-breakpoint
-- Money is a ledger: entries are only ever added.
REVOKE UPDATE, DELETE ON public.payments FROM clinickel_app;
--> statement-breakpoint
REVOKE UPDATE, DELETE ON public.advance_uses FROM clinickel_app;
--> statement-breakpoint
REVOKE UPDATE, DELETE ON public.payment_checks FROM clinickel_app;
