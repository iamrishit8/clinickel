SELECT app.protect_tenant_table('public.queue_entries');
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER sync_log AFTER INSERT OR UPDATE OR DELETE ON public.queue_entries
DEFERRABLE INITIALLY DEFERRED
FOR EACH ROW EXECUTE FUNCTION app.log_sync_change('clinic_id', 'id');
--> statement-breakpoint
-- A token is marked as left, never removed.
REVOKE DELETE ON public.queue_entries FROM clinickel_app;
