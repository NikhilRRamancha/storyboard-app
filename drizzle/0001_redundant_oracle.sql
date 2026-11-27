CREATE INDEX "acts_script_position_idx" ON "acts" USING btree ("script_id","position");--> statement-breakpoint
CREATE INDEX "dialogue_scene_time_idx" ON "dialogue_cues" USING btree ("scene_id","seconds","position");--> statement-breakpoint
CREATE INDEX "scenes_act_position_idx" ON "scenes" USING btree ("act_id","position");--> statement-breakpoint
CREATE INDEX "scripts_owner_updated_idx" ON "scripts" USING btree ("owner_user_id","updated_at");