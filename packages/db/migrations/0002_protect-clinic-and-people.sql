SELECT app.protect_tenant_table('public.clinics', 'id');
--> statement-breakpoint
SELECT app.protect_tenant_table('public.branches');
--> statement-breakpoint
SELECT app.protect_tenant_table('public.staff_members');
--> statement-breakpoint
SELECT app.protect_tenant_table('public.patients');
--> statement-breakpoint
SELECT app.protect_tenant_table('public.seed_runs');
