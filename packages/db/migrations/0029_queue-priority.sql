ALTER TABLE "queue_entries" ADD COLUMN "priority" text DEFAULT 'none' NOT NULL;--> statement-breakpoint
ALTER TABLE "queue_entries" ADD COLUMN "priority_reason" text;--> statement-breakpoint
ALTER TABLE "queue_entries" ADD COLUMN "went_ahead" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "queue_entries" ADD CONSTRAINT "queue_entries_priority" CHECK ("queue_entries"."priority" in ('none', 'elderly', 'emergency'));--> statement-breakpoint
ALTER TABLE "queue_entries" ADD CONSTRAINT "queue_entries_emergency" CHECK ("queue_entries"."priority" <> 'emergency' or "queue_entries"."priority_reason" is not null);