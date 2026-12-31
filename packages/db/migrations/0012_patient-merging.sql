ALTER TABLE "patients" ADD COLUMN "date_of_birth_estimated" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "patients" ADD COLUMN "merged_into_id" uuid;--> statement-breakpoint
ALTER TABLE "patients" ADD COLUMN "merged_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "patients" ADD CONSTRAINT "patients_merged_into" FOREIGN KEY ("clinic_id","merged_into_id") REFERENCES "public"."patients"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "patients_clinic_id_merged_into" ON "patients" USING btree ("clinic_id","merged_into_id");--> statement-breakpoint
CREATE INDEX "patients_clinic_id_date_of_birth" ON "patients" USING btree ("clinic_id","date_of_birth");--> statement-breakpoint
ALTER TABLE "patients" ADD CONSTRAINT "patients_not_into_itself" CHECK ("patients"."merged_into_id" <> "patients"."id");