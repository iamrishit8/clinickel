CREATE TABLE "delay_messages" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"clinic_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"notice_id" uuid NOT NULL,
	"patient_id" uuid NOT NULL,
	"appointment_id" uuid,
	"queue_entry_id" uuid,
	"body" text NOT NULL,
	"status" text NOT NULL,
	"why" text,
	"expires_at" timestamp with time zone NOT NULL,
	CONSTRAINT "delay_messages_status" CHECK ("delay_messages"."status" in ('queued', 'sent', 'not_sent')),
	CONSTRAINT "delay_messages_why" CHECK ("delay_messages"."why" in ('no_consent', 'expired', 'superseded', 'not_needed')),
	CONSTRAINT "delay_messages_of" CHECK (("delay_messages"."appointment_id" is null) <> ("delay_messages"."queue_entry_id" is null))
);
--> statement-breakpoint
CREATE TABLE "delay_notices" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"clinic_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"branch_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"date" date NOT NULL,
	"session" text,
	"minutes" integer NOT NULL,
	CONSTRAINT "delay_notices_clinic_id" UNIQUE("clinic_id","id"),
	CONSTRAINT "delay_notices_minutes" CHECK ("delay_notices"."minutes" >= 0)
);
--> statement-breakpoint
ALTER TABLE "delay_messages" ADD CONSTRAINT "delay_messages_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delay_messages" ADD CONSTRAINT "delay_messages_notice" FOREIGN KEY ("clinic_id","notice_id") REFERENCES "public"."delay_notices"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delay_messages" ADD CONSTRAINT "delay_messages_patient" FOREIGN KEY ("clinic_id","patient_id") REFERENCES "public"."patients"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delay_notices" ADD CONSTRAINT "delay_notices_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delay_notices" ADD CONSTRAINT "delay_notices_branch" FOREIGN KEY ("clinic_id","branch_id") REFERENCES "public"."branches"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "delay_notices" ADD CONSTRAINT "delay_notices_membership" FOREIGN KEY ("clinic_id","membership_id") REFERENCES "public"."memberships"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "delay_messages_notice_id" ON "delay_messages" USING btree ("clinic_id","notice_id");--> statement-breakpoint
CREATE INDEX "delay_notices_day" ON "delay_notices" USING btree ("clinic_id","branch_id","date");