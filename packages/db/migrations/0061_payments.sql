CREATE TABLE "advance_uses" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"clinic_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"patient_id" uuid NOT NULL,
	"bill_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"amount_paise" integer NOT NULL,
	"used_at" timestamp with time zone NOT NULL,
	CONSTRAINT "advance_uses_amount" CHECK ("advance_uses"."amount_paise" > 0)
);
--> statement-breakpoint
CREATE TABLE "payment_checks" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"clinic_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"payment_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"received" boolean NOT NULL,
	"checked_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "payments" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"clinic_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"patient_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"bill_id" uuid,
	"method" text NOT NULL,
	"amount_paise" integer NOT NULL,
	"reference" text,
	"upi_request" text,
	"to_verify" boolean NOT NULL,
	"date" date NOT NULL,
	"received_at" timestamp with time zone NOT NULL,
	CONSTRAINT "payments_clinic_id_id" UNIQUE("clinic_id","id"),
	CONSTRAINT "payments_amount" CHECK ("payments"."amount_paise" > 0),
	CONSTRAINT "payments_method" CHECK ("payments"."method" in ('cash', 'upi', 'card'))
);
--> statement-breakpoint
CREATE TABLE "upi_accounts" (
	"clinic_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"upi_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "upi_accounts_clinic_id_branch_id_pk" PRIMARY KEY("clinic_id","branch_id")
);
--> statement-breakpoint
ALTER TABLE "advance_uses" ADD CONSTRAINT "advance_uses_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "advance_uses" ADD CONSTRAINT "advance_uses_patient_fk" FOREIGN KEY ("clinic_id","patient_id") REFERENCES "public"."patients"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "advance_uses" ADD CONSTRAINT "advance_uses_bill_fk" FOREIGN KEY ("clinic_id","bill_id") REFERENCES "public"."bills"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_checks" ADD CONSTRAINT "payment_checks_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payment_checks" ADD CONSTRAINT "payment_checks_payment_fk" FOREIGN KEY ("clinic_id","payment_id") REFERENCES "public"."payments"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_patient_fk" FOREIGN KEY ("clinic_id","patient_id") REFERENCES "public"."patients"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_branch_fk" FOREIGN KEY ("clinic_id","branch_id") REFERENCES "public"."branches"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "payments" ADD CONSTRAINT "payments_bill_fk" FOREIGN KEY ("clinic_id","bill_id") REFERENCES "public"."bills"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "upi_accounts" ADD CONSTRAINT "upi_accounts_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "upi_accounts" ADD CONSTRAINT "upi_accounts_branch_fk" FOREIGN KEY ("clinic_id","branch_id") REFERENCES "public"."branches"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "advance_uses_patient" ON "advance_uses" USING btree ("clinic_id","patient_id");--> statement-breakpoint
CREATE INDEX "advance_uses_bill" ON "advance_uses" USING btree ("clinic_id","bill_id");--> statement-breakpoint
CREATE INDEX "payment_checks_payment" ON "payment_checks" USING btree ("clinic_id","payment_id");--> statement-breakpoint
CREATE INDEX "payments_day" ON "payments" USING btree ("clinic_id","date");--> statement-breakpoint
CREATE INDEX "payments_patient" ON "payments" USING btree ("clinic_id","patient_id");--> statement-breakpoint
CREATE INDEX "payments_bill" ON "payments" USING btree ("clinic_id","bill_id");