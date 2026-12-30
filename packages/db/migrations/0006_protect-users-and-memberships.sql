-- Move today's staff across first, while the new tables are unprotected. A migration
-- sets no clinic, so the old table's forced protection would otherwise hide every row
-- from an owner that is not a superuser.
ALTER TABLE public.staff_members NO FORCE ROW LEVEL SECURITY;
--> statement-breakpoint
INSERT INTO public.users (phone) SELECT DISTINCT phone FROM public.staff_members;
--> statement-breakpoint
-- The ID is kept, because audit entries name their actor by it.
INSERT INTO public.memberships
  (id, clinic_id, user_id, full_name, roles, registration_number, active, created_at, updated_at)
SELECT s.id, s.clinic_id, u.id, s.full_name, array[s.role], s.registration_number,
       s.active, s.created_at, s.updated_at
FROM public.staff_members s JOIN public.users u ON u.phone = s.phone;
--> statement-breakpoint
SELECT app.protect_tenant_table('public.memberships');
--> statement-breakpoint
SELECT app.protect_tenant_table('public.membership_branches');
--> statement-breakpoint
-- `users` belongs to no one clinic. The application may only read the rows of the
-- current clinic's staff. Not forced: the function below runs as the owner.
ALTER TABLE public.users ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY tenant_isolation ON public.users FOR SELECT USING (
  EXISTS (
    SELECT 1 FROM public.memberships m
    WHERE m.user_id = users.id AND m.clinic_id = app.current_clinic_id()
  )
);
--> statement-breakpoint
GRANT SELECT ON public.users TO clinickel_app;
--> statement-breakpoint
-- The user with this phone number, made if new. Answers with the ID alone, the same
-- either way, so a clinic cannot learn whether the number is known elsewhere.
CREATE FUNCTION app.user_id_for_phone(wanted text) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, pg_temp
AS $$
DECLARE
  found uuid;
BEGIN
  INSERT INTO public.users (phone) VALUES (wanted) ON CONFLICT (phone) DO NOTHING;
  SELECT id INTO found FROM public.users WHERE phone = wanted;
  RETURN found;
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.user_id_for_phone(text) FROM PUBLIC;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION app.user_id_for_phone(text) TO clinickel_app;
