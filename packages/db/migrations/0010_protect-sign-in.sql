SELECT app.protect_tenant_table('public.devices');
--> statement-breakpoint
SELECT app.protect_tenant_table('public.device_people');
--> statement-breakpoint
SELECT app.protect_tenant_table('public.sessions');
--> statement-breakpoint
SELECT app.protect_tenant_table('public.pins');
--> statement-breakpoint
SELECT app.protect_tenant_table('public.second_factors');
--> statement-breakpoint
-- What a sign-in transaction is about, set by the server. NULL matches no row.
CREATE FUNCTION app.current_sign_in_phone() RETURNS text
LANGUAGE sql STABLE
AS $$ SELECT nullif(current_setting('app.sign_in_phone', true), '') $$;
--> statement-breakpoint
CREATE FUNCTION app.current_user_id() RETURNS uuid
LANGUAGE sql STABLE
AS $$ SELECT nullif(current_setting('app.user_id', true), '')::uuid $$;
--> statement-breakpoint
ALTER TABLE public.otp_challenges ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE public.otp_challenges FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY own_number ON public.otp_challenges
  USING (phone = app.current_sign_in_phone())
  WITH CHECK (phone = app.current_sign_in_phone());
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON public.otp_challenges TO clinickel_app;
--> statement-breakpoint
-- Read only, and none of these refers back to another, so the policies cannot loop.
CREATE POLICY sign_in ON public.users FOR SELECT USING (phone = app.current_sign_in_phone());
--> statement-breakpoint
CREATE POLICY own_memberships ON public.memberships FOR SELECT
  USING (user_id = app.current_user_id());
--> statement-breakpoint
CREATE POLICY own_clinics ON public.clinics FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM public.memberships m
    WHERE m.clinic_id = clinics.id AND m.user_id = app.current_user_id()
  )
);
