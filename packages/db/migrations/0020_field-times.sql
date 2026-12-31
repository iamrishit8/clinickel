ALTER TABLE "consent_events" ADD COLUMN "answers" jsonb;--> statement-breakpoint
ALTER TABLE "patients" ADD COLUMN "field_times" jsonb DEFAULT '{}'::jsonb NOT NULL;