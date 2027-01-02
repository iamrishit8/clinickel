CREATE TABLE "certificate_cancellations" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"clinic_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"certificate_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"cancelled_at" timestamp with time zone NOT NULL,
	"reason" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "certificates" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"clinic_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"patient_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"date" date NOT NULL,
	"issued_at" timestamp with time zone NOT NULL,
	"code" text NOT NULL,
	"content" jsonb NOT NULL,
	"sheet" jsonb NOT NULL,
	CONSTRAINT "certificates_clinic_id_id" UNIQUE("clinic_id","id"),
	CONSTRAINT "certificates_code" UNIQUE("clinic_id","code"),
	CONSTRAINT "certificates_content" CHECK (jsonb_typeof("certificates"."content") = 'object')
);
--> statement-breakpoint
ALTER TABLE "certificate_cancellations" ADD CONSTRAINT "certificate_cancellations_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "certificate_cancellations" ADD CONSTRAINT "certificate_cancellations_certificate" FOREIGN KEY ("clinic_id","certificate_id") REFERENCES "public"."certificates"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_patient_fk" FOREIGN KEY ("clinic_id","patient_id") REFERENCES "public"."patients"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "certificate_cancellations_of" ON "certificate_cancellations" USING btree ("clinic_id","certificate_id");--> statement-breakpoint
CREATE INDEX "certificates_patient" ON "certificates" USING btree ("clinic_id","patient_id","issued_at");