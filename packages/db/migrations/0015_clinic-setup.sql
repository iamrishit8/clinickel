CREATE TABLE "doctor_profiles" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"clinic_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"membership_id" uuid NOT NULL,
	"qualifications" text,
	"consultation_fee_paise" integer NOT NULL,
	"follow_up_fee_paise" integer NOT NULL,
	"follow_up_days" integer NOT NULL,
	CONSTRAINT "doctor_profiles_member" UNIQUE("clinic_id","membership_id"),
	CONSTRAINT "doctor_profiles_amounts" CHECK ("doctor_profiles"."consultation_fee_paise" >= 0 and "doctor_profiles"."follow_up_fee_paise" >= 0 and "doctor_profiles"."follow_up_days" >= 0)
);
--> statement-breakpoint
CREATE TABLE "letterheads" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"clinic_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"tagline" text,
	"footer" text,
	"logo" text,
	CONSTRAINT "letterheads_clinic" UNIQUE("clinic_id")
);
--> statement-breakpoint
CREATE TABLE "opening_periods" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"clinic_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"branch_id" uuid NOT NULL,
	"day" smallint NOT NULL,
	"opens" text NOT NULL,
	"closes" text NOT NULL,
	CONSTRAINT "opening_periods_start" UNIQUE("clinic_id","branch_id","day","opens"),
	CONSTRAINT "opening_periods_day" CHECK ("opening_periods"."day" between 1 and 7),
	CONSTRAINT "opening_periods_order" CHECK ("opening_periods"."closes" > "opening_periods"."opens")
);
--> statement-breakpoint
ALTER TABLE "doctor_profiles" ADD CONSTRAINT "doctor_profiles_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "doctor_profiles" ADD CONSTRAINT "doctor_profiles_membership" FOREIGN KEY ("clinic_id","membership_id") REFERENCES "public"."memberships"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "letterheads" ADD CONSTRAINT "letterheads_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opening_periods" ADD CONSTRAINT "opening_periods_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "opening_periods" ADD CONSTRAINT "opening_periods_branch" FOREIGN KEY ("clinic_id","branch_id") REFERENCES "public"."branches"("clinic_id","id") ON DELETE no action ON UPDATE no action;