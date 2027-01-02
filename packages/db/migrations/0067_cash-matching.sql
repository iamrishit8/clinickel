CREATE TABLE "cash_counts" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"clinic_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"branch_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"date" date NOT NULL,
	"opening_paise" integer NOT NULL,
	"received_paise" integer NOT NULL,
	"returned_paise" integer NOT NULL,
	"counted_paise" integer NOT NULL,
	"reason" text,
	"counted_at" timestamp with time zone NOT NULL,
	CONSTRAINT "cash_counts_amount" CHECK ("cash_counts"."counted_paise" >= 0),
	CONSTRAINT "cash_counts_reason" CHECK ("cash_counts"."counted_paise" = "cash_counts"."opening_paise" + "cash_counts"."received_paise" - "cash_counts"."returned_paise" or "cash_counts"."reason" is not null)
);
--> statement-breakpoint
CREATE TABLE "cash_openings" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"clinic_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"branch_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"date" date NOT NULL,
	"opening_paise" integer NOT NULL,
	"carried_paise" integer,
	"reason" text,
	"recorded_at" timestamp with time zone NOT NULL,
	CONSTRAINT "cash_openings_amount" CHECK ("cash_openings"."opening_paise" >= 0),
	CONSTRAINT "cash_openings_reason" CHECK ("cash_openings"."carried_paise" is null or "cash_openings"."opening_paise" = "cash_openings"."carried_paise" or "cash_openings"."reason" is not null)
);
--> statement-breakpoint
ALTER TABLE "cash_counts" ADD CONSTRAINT "cash_counts_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_counts" ADD CONSTRAINT "cash_counts_branch_fk" FOREIGN KEY ("clinic_id","branch_id") REFERENCES "public"."branches"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_openings" ADD CONSTRAINT "cash_openings_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_openings" ADD CONSTRAINT "cash_openings_branch_fk" FOREIGN KEY ("clinic_id","branch_id") REFERENCES "public"."branches"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cash_counts_day" ON "cash_counts" USING btree ("clinic_id","date");--> statement-breakpoint
CREATE INDEX "cash_openings_day" ON "cash_openings" USING btree ("clinic_id","date");