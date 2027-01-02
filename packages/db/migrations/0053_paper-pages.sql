CREATE TABLE "paper_pages" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"clinic_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"patient_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"date" date NOT NULL,
	"image" text NOT NULL,
	"width" integer NOT NULL,
	"height" integer NOT NULL,
	"edges" text NOT NULL,
	"sharpness" text NOT NULL,
	"glare" text NOT NULL,
	CONSTRAINT "paper_pages_edges" CHECK ("paper_pages"."edges" in ('found', 'moved', 'not_found')),
	CONSTRAINT "paper_pages_sharpness" CHECK ("paper_pages"."sharpness" in ('sharp', 'blurred', 'unchecked')),
	CONSTRAINT "paper_pages_glare" CHECK ("paper_pages"."glare" in ('none', 'found', 'unchecked'))
);
--> statement-breakpoint
ALTER TABLE "paper_pages" ADD CONSTRAINT "paper_pages_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "paper_pages" ADD CONSTRAINT "paper_pages_patient" FOREIGN KEY ("clinic_id","patient_id") REFERENCES "public"."patients"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "paper_pages_patient_id" ON "paper_pages" USING btree ("clinic_id","patient_id");