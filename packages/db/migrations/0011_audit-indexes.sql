CREATE INDEX "audit_log_actor" ON "audit_log" USING btree ("clinic_id","actor_id","seq");--> statement-breakpoint
CREATE INDEX "audit_log_entity" ON "audit_log" USING btree ("clinic_id","entity_id","seq");--> statement-breakpoint
CREATE INDEX "audit_log_time" ON "audit_log" USING btree ("clinic_id","occurred_at");