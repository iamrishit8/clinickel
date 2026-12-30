-- The application connects as this role, which cannot skip row-level security.
-- It gets a login and password outside migrations, so none are stored here.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'clinickel_app') THEN
    CREATE ROLE clinickel_app NOLOGIN NOSUPERUSER NOBYPASSRLS;
  END IF;
END
$$;
--> statement-breakpoint
CREATE SCHEMA app;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public, app TO clinickel_app;
--> statement-breakpoint
-- NULL when no clinic is set, which matches no row.
CREATE FUNCTION app.current_clinic_id() RETURNS uuid
LANGUAGE sql STABLE
AS $$ SELECT nullif(current_setting('app.clinic_id', true), '')::uuid $$;
--> statement-breakpoint
-- Call once for every clinic-owned table, in the migration that follows its creation.
CREATE FUNCTION app.protect_tenant_table(target regclass, tenant_column name DEFAULT 'clinic_id')
RETURNS void
LANGUAGE plpgsql
AS $$
BEGIN
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', target);
  EXECUTE format('ALTER TABLE %s FORCE ROW LEVEL SECURITY', target);
  EXECUTE format(
    'CREATE POLICY tenant_isolation ON %s USING (%I = app.current_clinic_id()) WITH CHECK (%I = app.current_clinic_id())',
    target, tenant_column, tenant_column
  );
  EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %s TO clinickel_app', target);
END
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION app.protect_tenant_table(regclass, name) FROM PUBLIC;
