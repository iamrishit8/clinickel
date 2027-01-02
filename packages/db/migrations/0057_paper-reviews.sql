CREATE TABLE "paper_reviews" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"clinic_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"page_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"date" date NOT NULL,
	"outcome" text NOT NULL,
	"review" jsonb,
	CONSTRAINT "paper_reviews_outcome" CHECK ("paper_reviews"."outcome" in ('used', 'set_aside')),
	CONSTRAINT "paper_reviews_used" CHECK (("paper_reviews"."outcome" = 'used') = ("paper_reviews"."review" is not null))
);
--> statement-breakpoint
ALTER TABLE "paper_reviews" ADD CONSTRAINT "paper_reviews_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "paper_reviews" ADD CONSTRAINT "paper_reviews_page" FOREIGN KEY ("clinic_id","page_id") REFERENCES "public"."paper_pages"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "paper_reviews_page_id" ON "paper_reviews" USING btree ("clinic_id","page_id");