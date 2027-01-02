CREATE TABLE "signed_prescriptions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"clinic_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"patient_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"date" date NOT NULL,
	"version" integer NOT NULL,
	"signed_at" timestamp with time zone NOT NULL,
	"items" jsonb NOT NULL,
	"advice" text NOT NULL,
	"overrides" jsonb,
	"safety" jsonb NOT NULL,
	"sheet" jsonb NOT NULL,
	CONSTRAINT "signed_prescriptions_items" CHECK (jsonb_typeof("signed_prescriptions"."items") = 'array'),
	CONSTRAINT "signed_prescriptions_version" CHECK ("signed_prescriptions"."version" >= 1)
);
--> statement-breakpoint
ALTER TABLE "signed_prescriptions" ADD CONSTRAINT "signed_prescriptions_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "signed_prescriptions" ADD CONSTRAINT "signed_prescriptions_patient_fk" FOREIGN KEY ("clinic_id","patient_id") REFERENCES "public"."patients"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "signed_prescriptions_patient" ON "signed_prescriptions" USING btree ("clinic_id","patient_id","date");