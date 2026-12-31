SELECT app.protect_tenant_table('public.consent_events');
--> statement-breakpoint
-- A ledger: what was agreed or withdrawn is never rewritten.
REVOKE UPDATE, DELETE ON public.consent_events FROM clinickel_app;
