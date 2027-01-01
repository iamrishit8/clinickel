CREATE TABLE "waiting_screens" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"clinic_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"branch_id" uuid NOT NULL,
	"secret_hash" text NOT NULL,
	"languages" text NOT NULL,
	"show_names" boolean NOT NULL,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "waiting_screens_languages" CHECK ("waiting_screens"."languages" in ('hi-en', 'hi', 'en'))
);
--> statement-breakpoint
ALTER TABLE "waiting_screens" ADD CONSTRAINT "waiting_screens_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "waiting_screens" ADD CONSTRAINT "waiting_screens_branch" FOREIGN KEY ("clinic_id","branch_id") REFERENCES "public"."branches"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
SELECT app.protect_tenant_table('public.waiting_screens');
--> statement-breakpoint
-- A screen is turned off, never removed.
REVOKE DELETE ON public.waiting_screens FROM clinickel_app;
