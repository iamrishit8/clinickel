SELECT app.protect_tenant_table('public.paper_pages');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.paper_pages
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'id');
--> statement-breakpoint
-- A ledger: a kept photo is never replaced or removed.
REVOKE UPDATE, DELETE ON public.paper_pages FROM clinickel_app;
