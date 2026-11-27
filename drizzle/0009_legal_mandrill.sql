ALTER TABLE "dialogue_cues" ADD COLUMN "character_id" uuid;--> statement-breakpoint
ALTER TABLE "dialogue_cues" ADD COLUMN "audio_key" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "dialogue_cues" ADD CONSTRAINT "dialogue_cues_character_id_characters_id_fk" FOREIGN KEY ("character_id") REFERENCES "public"."characters"("id") ON DELETE set null ON UPDATE no action;