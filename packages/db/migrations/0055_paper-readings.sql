ALTER TABLE "paper_pages" ADD CONSTRAINT "paper_pages_clinic_id" UNIQUE("clinic_id","id");
--> statement-breakpoint
CREATE TABLE "paper_reading_requests" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"clinic_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"page_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	CONSTRAINT "paper_reading_requests_clinic_id" UNIQUE("clinic_id","id")
);
--> statement-breakpoint
CREATE TABLE "paper_readings" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"clinic_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"request_id" uuid NOT NULL,
	"model" text,
	"demonstration" boolean DEFAULT false NOT NULL,
	"draft" jsonb,
	"failure" text,
	CONSTRAINT "paper_readings_outcome" CHECK (("paper_readings"."draft" is null) <> ("paper_readings"."failure" is null)),
	CONSTRAINT "paper_readings_failure" CHECK ("paper_readings"."failure" in ('refused', 'unusable', 'rejected', 'gave_up'))
);
--> statement-breakpoint
ALTER TABLE "paper_reading_requests" ADD CONSTRAINT "paper_reading_requests_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "paper_reading_requests" ADD CONSTRAINT "paper_reading_requests_page" FOREIGN KEY ("clinic_id","page_id") REFERENCES "public"."paper_pages"("clinic_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "paper_readings" ADD CONSTRAINT "paper_readings_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "paper_readings" ADD CONSTRAINT "paper_readings_request" FOREIGN KEY ("clinic_id","request_id") REFERENCES "public"."paper_reading_requests"("clinic_id","id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "paper_reading_requests_page_id" ON "paper_reading_requests" USING btree ("clinic_id","page_id");
--> statement-breakpoint
CREATE INDEX "paper_readings_request_id" ON "paper_readings" USING btree ("clinic_id","request_id");