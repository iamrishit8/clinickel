CREATE TABLE "bills" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"clinic_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"patient_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"series" text NOT NULL,
	"financial_year" text NOT NULL,
	"sequence" integer NOT NULL,
	"number" text NOT NULL,
	"date" date NOT NULL,
	"issued_at" timestamp with time zone NOT NULL,
	"document" text NOT NULL,
	"lines" jsonb NOT NULL,
	"sheet" jsonb NOT NULL,
	"total_paise" integer NOT NULL,
	"taxable_paise" integer NOT NULL,
	"cgst_paise" integer NOT NULL,
	"sgst_paise" integer NOT NULL,
	CONSTRAINT "bills_clinic_id_id" UNIQUE("clinic_id","id"),
	CONSTRAINT "bills_number" UNIQUE("clinic_id","series","financial_year","sequence"),
	CONSTRAINT "bills_totals" CHECK ("bills"."total_paise" = "bills"."taxable_paise" + "bills"."cgst_paise" + "bills"."sgst_paise"),
	CONSTRAINT "bills_lines" CHECK (jsonb_typeof("bills"."lines") = 'array')
);
--> statement-breakpoint
CREATE TABLE "services" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"clinic_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"name" text NOT NULL,
	"kind" text NOT NULL,
	"price_paise" integer NOT NULL,
	"gst_rate" integer,
	"tax_code" text,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "services_clinic_id_id" UNIQUE("clinic_id","id"),
	CONSTRAINT "services_price" CHECK ("services"."price_paise" >= 0)
);
--> statement-breakpoint
CREATE TABLE "tax_registrations" (
	"clinic_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"gstin" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tax_registrations_clinic_id_branch_id_pk" PRIMARY KEY("clinic_id","branch_id")
);
--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_patient_fk" FOREIGN KEY ("clinic_id","patient_id") REFERENCES "public"."patients"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bills" ADD CONSTRAINT "bills_branch_fk" FOREIGN KEY ("clinic_id","branch_id") REFERENCES "public"."branches"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "services" ADD CONSTRAINT "services_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tax_registrations" ADD CONSTRAINT "tax_registrations_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tax_registrations" ADD CONSTRAINT "tax_registrations_branch_fk" FOREIGN KEY ("clinic_id","branch_id") REFERENCES "public"."branches"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bills_day" ON "bills" USING btree ("clinic_id","date");--> statement-breakpoint
CREATE INDEX "bills_patient" ON "bills" USING btree ("clinic_id","patient_id","issued_at");