CREATE TABLE "medicines" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"clinic_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"brand" text,
	"salts" jsonb NOT NULL,
	"form" text NOT NULL,
	"added_by" uuid NOT NULL,
	"removed_at" timestamp with time zone,
	CONSTRAINT "medicines_clinic_id_id" UNIQUE("clinic_id","id"),
	CONSTRAINT "medicines_form" CHECK ("medicines"."form" in ('tablet', 'capsule', 'syrup', 'suspension', 'drops', 'injection', 'inhaler', 'nasal_spray', 'cream', 'ointment', 'gel', 'lotion', 'powder', 'solution', 'suppository', 'other')),
	CONSTRAINT "medicines_salts" CHECK (jsonb_array_length("medicines"."salts") > 0)
);
--> statement-breakpoint
ALTER TABLE "medicines" ADD CONSTRAINT "medicines_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE no action ON UPDATE no action;