CREATE TABLE "discount_decisions" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"clinic_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"request_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"approved" boolean NOT NULL,
	"decided_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "discount_limits" (
	"clinic_id" uuid NOT NULL,
	"role" text NOT NULL,
	"max_percent" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "discount_limits_clinic_id_role_pk" PRIMARY KEY("clinic_id","role"),
	CONSTRAINT "discount_limits_percent" CHECK ("discount_limits"."max_percent" between 0 and 100)
);
--> statement-breakpoint
CREATE TABLE "discount_requests" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"clinic_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"patient_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"asked" jsonb NOT NULL,
	"items" jsonb NOT NULL,
	"gross_paise" integer NOT NULL,
	"discount_paise" integer NOT NULL,
	"reason" text NOT NULL,
	"date" date NOT NULL,
	"asked_at" timestamp with time zone NOT NULL,
	CONSTRAINT "discount_requests_clinic_id_id" UNIQUE("clinic_id","id"),
	CONSTRAINT "discount_requests_amount" CHECK ("discount_requests"."discount_paise" > 0 and "discount_requests"."discount_paise" <= "discount_requests"."gross_paise")
);
--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "discount_paise" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "discount_reason" text;--> statement-breakpoint
ALTER TABLE "bills" ADD COLUMN "discount_request_id" uuid;--> statement-breakpoint
ALTER TABLE "discount_decisions" ADD CONSTRAINT "discount_decisions_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discount_decisions" ADD CONSTRAINT "discount_decisions_request_fk" FOREIGN KEY ("clinic_id","request_id") REFERENCES "public"."discount_requests"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discount_limits" ADD CONSTRAINT "discount_limits_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discount_requests" ADD CONSTRAINT "discount_requests_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discount_requests" ADD CONSTRAINT "discount_requests_patient_fk" FOREIGN KEY ("clinic_id","patient_id") REFERENCES "public"."patients"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "discount_requests" ADD CONSTRAINT "discount_requests_branch_fk" FOREIGN KEY ("clinic_id","branch_id") REFERENCES "public"."branches"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "discount_decisions_request" ON "discount_decisions" USING btree ("clinic_id","request_id");--> statement-breakpoint
CREATE INDEX "discount_requests_day" ON "discount_requests" USING btree ("clinic_id","date");