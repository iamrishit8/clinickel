SELECT app.protect_tenant_table('public.delay_notices');
--> statement-breakpoint
SELECT app.protect_tenant_table('public.delay_messages');
--> statement-breakpoint
-- What patients were told is kept.
REVOKE UPDATE, DELETE ON public.delay_notices FROM clinickel_app;
--> statement-breakpoint
REVOKE DELETE ON public.delay_messages FROM clinickel_app;
