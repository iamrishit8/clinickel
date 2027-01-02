CREATE TABLE "expense_payments" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"clinic_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expense_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"method" text NOT NULL,
	"amount_paise" integer NOT NULL,
	"reference" text,
	"date" date NOT NULL,
	"paid_at" timestamp with time zone NOT NULL,
	CONSTRAINT "expense_payments_clinic_id_id" UNIQUE("clinic_id","id"),
	CONSTRAINT "expense_payments_amount" CHECK ("expense_payments"."amount_paise" > 0),
	CONSTRAINT "expense_payments_method" CHECK ("expense_payments"."method" in ('cash', 'upi', 'bank', 'cheque', 'card'))
);
--> statement-breakpoint
CREATE TABLE "expense_strikes" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"clinic_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expense_id" uuid,
	"payment_id" uuid,
	"membership_id" uuid NOT NULL,
	"reason" text NOT NULL,
	"struck_at" timestamp with time zone NOT NULL,
	CONSTRAINT "expense_strikes_one" CHECK (num_nonnulls("expense_strikes"."expense_id", "expense_strikes"."payment_id") = 1)
);
--> statement-breakpoint
CREATE TABLE "expenses" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"clinic_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"branch_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"vendor_id" uuid,
	"vendor_gstin" text,
	"category" text NOT NULL,
	"description" text NOT NULL,
	"bill_number" text,
	"bill_date" date NOT NULL,
	"amount_paise" integer NOT NULL,
	"gst_paise" integer NOT NULL,
	"recorded_at" timestamp with time zone NOT NULL,
	CONSTRAINT "expenses_clinic_id_id" UNIQUE("clinic_id","id"),
	CONSTRAINT "expenses_amount" CHECK ("expenses"."amount_paise" > 0),
	CONSTRAINT "expenses_gst" CHECK ("expenses"."gst_paise" between 0 and "expenses"."amount_paise")
);
--> statement-breakpoint
CREATE TABLE "vendors" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"clinic_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"name" text NOT NULL,
	"phone" text,
	"gstin" text,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "vendors_clinic_id_id" UNIQUE("clinic_id","id")
);
--> statement-breakpoint
ALTER TABLE "cash_counts" DROP CONSTRAINT "cash_counts_reason";--> statement-breakpoint
ALTER TABLE "cash_counts" ADD COLUMN "paid_out_paise" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "expense_payments" ADD CONSTRAINT "expense_payments_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_payments" ADD CONSTRAINT "expense_payments_expense_fk" FOREIGN KEY ("clinic_id","expense_id") REFERENCES "public"."expenses"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_payments" ADD CONSTRAINT "expense_payments_branch_fk" FOREIGN KEY ("clinic_id","branch_id") REFERENCES "public"."branches"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_strikes" ADD CONSTRAINT "expense_strikes_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_strikes" ADD CONSTRAINT "expense_strikes_expense_fk" FOREIGN KEY ("clinic_id","expense_id") REFERENCES "public"."expenses"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_strikes" ADD CONSTRAINT "expense_strikes_payment_fk" FOREIGN KEY ("clinic_id","payment_id") REFERENCES "public"."expense_payments"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_branch_fk" FOREIGN KEY ("clinic_id","branch_id") REFERENCES "public"."branches"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expenses" ADD CONSTRAINT "expenses_vendor_fk" FOREIGN KEY ("clinic_id","vendor_id") REFERENCES "public"."vendors"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vendors" ADD CONSTRAINT "vendors_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "expense_payments_day" ON "expense_payments" USING btree ("clinic_id","date");--> statement-breakpoint
CREATE INDEX "expense_payments_expense" ON "expense_payments" USING btree ("clinic_id","expense_id");--> statement-breakpoint
CREATE INDEX "expenses_bill_date" ON "expenses" USING btree ("clinic_id","bill_date");--> statement-breakpoint
ALTER TABLE "cash_counts" ADD CONSTRAINT "cash_counts_reason" CHECK ("cash_counts"."counted_paise" = "cash_counts"."opening_paise" + "cash_counts"."received_paise" - "cash_counts"."returned_paise" - "cash_counts"."paid_out_paise" or "cash_counts"."reason" is not null);