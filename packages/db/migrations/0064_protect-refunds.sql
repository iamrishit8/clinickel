SELECT app.protect_tenant_table('public.credit_notes');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.credit_notes
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'id');
--> statement-breakpoint
SELECT app.protect_tenant_table('public.refunds');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.refunds
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'id');
--> statement-breakpoint
-- Money is a ledger: entries are only ever added.
REVOKE UPDATE, DELETE ON public.credit_notes FROM clinickel_app;
--> statement-breakpoint
REVOKE UPDATE, DELETE ON public.refunds FROM clinickel_app;
