CREATE TABLE "vital_readings" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"clinic_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"patient_id" uuid NOT NULL,
	"taken_at" timestamp with time zone NOT NULL,
	"weight_kg" double precision,
	"height_cm" double precision,
	"head_cm" double precision,
	"temperature_f" double precision,
	"pulse" double precision,
	"systolic" double precision,
	"diastolic" double precision,
	"spo2" double precision,
	"respiratory" double precision,
	"strikes_id" uuid,
	"recorded_by" uuid NOT NULL,
	CONSTRAINT "vital_readings_clinic_id_id" UNIQUE("clinic_id","id"),
	CONSTRAINT "vital_readings_content" CHECK (("vital_readings"."strikes_id" is null) = (num_nonnulls("vital_readings"."weight_kg", "vital_readings"."height_cm", "vital_readings"."head_cm", "vital_readings"."temperature_f", "vital_readings"."pulse", "vital_readings"."systolic", "vital_readings"."diastolic", "vital_readings"."spo2", "vital_readings"."respiratory") > 0))
);
--> statement-breakpoint
ALTER TABLE "vital_readings" ADD CONSTRAINT "vital_readings_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vital_readings" ADD CONSTRAINT "vital_readings_patient" FOREIGN KEY ("clinic_id","patient_id") REFERENCES "public"."patients"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vital_readings" ADD CONSTRAINT "vital_readings_strikes" FOREIGN KEY ("clinic_id","strikes_id") REFERENCES "public"."vital_readings"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "vital_readings_patient_id" ON "vital_readings" USING btree ("clinic_id","patient_id");