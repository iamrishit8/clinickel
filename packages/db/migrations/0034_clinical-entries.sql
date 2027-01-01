CREATE TABLE "clinical_entries" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"clinic_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"patient_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"name" text,
	"note" text,
	"ends_id" uuid,
	"ended_reason" text,
	"recorded_by" uuid NOT NULL,
	CONSTRAINT "clinical_entries_clinic_id_id" UNIQUE("clinic_id","id"),
	CONSTRAINT "clinical_entries_kind" CHECK ("clinical_entries"."kind" in ('allergy', 'condition', 'medicine', 'no_known_allergies')),
	CONSTRAINT "clinical_entries_reason" CHECK ("clinical_entries"."ended_reason" in ('stopped', 'mistake')),
	CONSTRAINT "clinical_entries_ending" CHECK (("clinical_entries"."ends_id" is null) = ("clinical_entries"."ended_reason" is null)),
	CONSTRAINT "clinical_entries_named" CHECK (("clinical_entries"."kind" = 'no_known_allergies') = ("clinical_entries"."name" is null))
);
--> statement-breakpoint
ALTER TABLE "clinical_entries" ADD CONSTRAINT "clinical_entries_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clinical_entries" ADD CONSTRAINT "clinical_entries_patient" FOREIGN KEY ("clinic_id","patient_id") REFERENCES "public"."patients"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "clinical_entries" ADD CONSTRAINT "clinical_entries_ends" FOREIGN KEY ("clinic_id","ends_id") REFERENCES "public"."clinical_entries"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "clinical_entries_patient_id" ON "clinical_entries" USING btree ("clinic_id","patient_id");--> statement-breakpoint
CREATE INDEX "queue_entries_patient_id" ON "queue_entries" USING btree ("clinic_id","patient_id");