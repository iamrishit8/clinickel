ALTER TABLE "sync_state" ADD COLUMN "peer_id" uuid;--> statement-breakpoint
ALTER TABLE "sync_state" ADD COLUMN "resend" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "sync_state" ADD COLUMN "clock_ahead_ms" bigint;