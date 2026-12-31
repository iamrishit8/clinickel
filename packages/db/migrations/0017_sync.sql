CREATE TABLE "sync_changes" (
	"clinic_id" uuid NOT NULL,
	"table_name" text NOT NULL,
	"row_key" jsonb NOT NULL,
	"seq" bigint NOT NULL,
	"deleted" boolean NOT NULL,
	"changed_at" timestamp with time zone NOT NULL,
	"local" boolean NOT NULL,
	CONSTRAINT "sync_changes_clinic_id_table_name_row_key_pk" PRIMARY KEY("clinic_id","table_name","row_key"),
	CONSTRAINT "sync_changes_seq" UNIQUE("clinic_id","seq")
);
--> statement-breakpoint
CREATE TABLE "sync_held" (
	"clinic_id" uuid NOT NULL,
	"table_name" text NOT NULL,
	"row_key" jsonb NOT NULL,
	"change" jsonb NOT NULL,
	"error_code" text NOT NULL,
	"held_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "sync_held_clinic_id_table_name_row_key_pk" PRIMARY KEY("clinic_id","table_name","row_key")
);
--> statement-breakpoint
CREATE TABLE "sync_hubs" (
	"id" uuid PRIMARY KEY DEFAULT uuidv7() NOT NULL,
	"clinic_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"name" text NOT NULL,
	"key_hash" text NOT NULL,
	"last_seen_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "sync_hubs_clinic_id_id" UNIQUE("clinic_id","id")
);
--> statement-breakpoint
CREATE TABLE "sync_state" (
	"clinic_id" uuid PRIMARY KEY NOT NULL,
	"pushed_seq" bigint DEFAULT 0 NOT NULL,
	"pulled_seq" bigint DEFAULT 0 NOT NULL,
	"last_synced_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "sync_hubs" ADD CONSTRAINT "sync_hubs_clinic_id_clinics_id_fk" FOREIGN KEY ("clinic_id") REFERENCES "public"."clinics"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "sync_hubs_key" ON "sync_hubs" USING btree ("clinic_id","key_hash");