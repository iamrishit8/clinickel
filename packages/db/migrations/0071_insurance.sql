CREATE TABLE "claim_events" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"clinic_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"claim_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"status" text NOT NULL,
	"date" date NOT NULL,
	"amount_paise" integer,
	"reference" text,
	"note" text,
	"at" timestamp with time zone NOT NULL,
	CONSTRAINT "claim_events_amount" CHECK ("claim_events"."amount_paise" >= 0)
);
--> statement-breakpoint
CREATE TABLE "claim_releases" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"clinic_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"claim_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"diagnosis" text,
	"prescription_ids" jsonb NOT NULL,
	"certificate_ids" jsonb NOT NULL,
	"released_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "claims" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"clinic_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"patient_id" uuid NOT NULL,
	"branch_id" uuid NOT NULL,
	"membership_id" uuid NOT NULL,
	"policy_id" uuid NOT NULL,
	"policy" jsonb NOT NULL,
	"bill_ids" jsonb NOT NULL,
	"claimed_paise" integer NOT NULL,
	"prepared_at" timestamp with time zone NOT NULL,
	CONSTRAINT "claims_clinic_id_id" UNIQUE("clinic_id","id"),
	CONSTRAINT "claims_bills" CHECK (jsonb_typeof("claims"."bill_ids") = 'array'),
	CONSTRAINT "claims_amount" CHECK ("claims"."claimed_paise" > 0)
);
--> statement-breakpoint
CREATE TABLE "insurance_policies" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"clinic_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"patient_id" uuid NOT NULL,
	"insurer" text NOT NULL,
	"tpa" text,
	"policy_number" text NOT NULL,
	"member_id" text,
	"holder_name" text NOT NULL,
	"relation" text NOT NULL,
	"employer" text,
	"valid_from" date,
	"valid_to" date,
	"active" boolean DEFAULT true NOT NULL,
	CONSTRAINT "insurance_policies_clinic_id_id" UNIQUE("clinic_id","id")
);
--> statement-breakpoint
ALTER TABLE "claim_events" ADD CONSTRAINT "claim_events_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_events" ADD CONSTRAINT "claim_events_claim_fk" FOREIGN KEY ("clinic_id","claim_id") REFERENCES "public"."claims"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_releases" ADD CONSTRAINT "claim_releases_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claim_releases" ADD CONSTRAINT "claim_releases_claim_fk" FOREIGN KEY ("clinic_id","claim_id") REFERENCES "public"."claims"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claims" ADD CONSTRAINT "claims_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claims" ADD CONSTRAINT "claims_patient_fk" FOREIGN KEY ("clinic_id","patient_id") REFERENCES "public"."patients"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claims" ADD CONSTRAINT "claims_branch_fk" FOREIGN KEY ("clinic_id","branch_id") REFERENCES "public"."branches"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "claims" ADD CONSTRAINT "claims_policy_fk" FOREIGN KEY ("clinic_id","policy_id") REFERENCES "public"."insurance_policies"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insurance_policies" ADD CONSTRAINT "insurance_policies_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "insurance_policies" ADD CONSTRAINT "insurance_policies_patient_fk" FOREIGN KEY ("clinic_id","patient_id") REFERENCES "public"."patients"("clinic_id","id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "claim_events_claim" ON "claim_events" USING btree ("clinic_id","claim_id");--> statement-breakpoint
CREATE INDEX "claim_releases_claim" ON "claim_releases" USING btree ("clinic_id","claim_id");--> statement-breakpoint
CREATE INDEX "claims_patient" ON "claims" USING btree ("clinic_id","patient_id");--> statement-breakpoint
CREATE INDEX "insurance_policies_patient" ON "insurance_policies" USING btree ("clinic_id","patient_id");