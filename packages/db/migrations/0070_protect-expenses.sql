SELECT app.protect_tenant_table('public.vendors');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.vendors
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'id');
--> statement-breakpoint
SELECT app.protect_tenant_table('public.expenses');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.expenses
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'id');
--> statement-breakpoint
SELECT app.protect_tenant_table('public.expense_payments');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.expense_payments
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'id');
--> statement-breakpoint
SELECT app.protect_tenant_table('public.expense_strikes');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.expense_strikes
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'id');
--> statement-breakpoint
-- A vendor is closed, never removed. Money paid out is a ledger.
REVOKE DELETE ON public.vendors FROM clinickel_app;
--> statement-breakpoint
REVOKE UPDATE, DELETE ON public.expenses FROM clinickel_app;
--> statement-breakpoint
REVOKE UPDATE, DELETE ON public.expense_payments FROM clinickel_app;
--> statement-breakpoint
REVOKE UPDATE, DELETE ON public.expense_strikes FROM clinickel_app;
