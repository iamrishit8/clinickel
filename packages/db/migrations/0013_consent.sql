CREATE TABLE "consent_events" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"clinic_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"patient_id" uuid NOT NULL,
	"purpose" text NOT NULL,
	"decision" text NOT NULL,
	"language" text NOT NULL,
	"notice_language" text,
	"notice_version" integer,
	"method" text NOT NULL,
	"guardian_name" text,
	"guardian_relation" text,
	"recorded_by" uuid,
	CONSTRAINT "consent_events_purpose" CHECK ("consent_events"."purpose" in ('care', 'messages', 'record_sharing', 'promotions')),
	CONSTRAINT "consent_events_decision" CHECK ("consent_events"."decision" in ('given', 'withdrawn')),
	CONSTRAINT "consent_events_method" CHECK ("consent_events"."method" in ('verbal', 'written')),
	CONSTRAINT "consent_events_guardian_relation" CHECK ("consent_events"."guardian_relation" in ('mother', 'father', 'legal_guardian')),
	CONSTRAINT "consent_events_guardian_whole" CHECK (("consent_events"."guardian_name" is null) = ("consent_events"."guardian_relation" is null)),
	CONSTRAINT "consent_events_notice_when_given" CHECK (("consent_events"."decision" = 'given') = ("consent_events"."notice_version" is not null and "consent_events"."notice_language" is not null))
);
--> statement-breakpoint
ALTER TABLE "consent_events" ADD CONSTRAINT "consent_events_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "consent_events" ADD CONSTRAINT "consent_events_patient" FOREIGN KEY ("clinic_id","patient_id") REFERENCES "public"."patients"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "consent_events_clinic_id_patient" ON "consent_events" USING btree ("clinic_id","patient_id");