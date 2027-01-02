SELECT app.protect_tenant_table('public.paper_reviews');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.paper_reviews
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'id');
--> statement-breakpoint
-- A ledger: what was done with a page is never replaced or removed.
REVOKE UPDATE, DELETE ON public.paper_reviews FROM clinickel_app;
