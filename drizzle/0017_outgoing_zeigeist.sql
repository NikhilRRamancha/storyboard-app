CREATE TABLE "scene_actions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"scene_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"after_cue_id" uuid,
	"text" text NOT NULL
);
--> statement-breakpoint
ALTER TABLE "scene_actions" ADD CONSTRAINT "scene_actions_scene_id_scenes_id_fk" FOREIGN KEY ("scene_id") REFERENCES "public"."scenes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "scene_actions_scene_position_idx" ON "scene_actions" USING btree ("scene_id","position");