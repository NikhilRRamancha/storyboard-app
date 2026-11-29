CREATE TABLE "scene_elements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"scene_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"type" varchar(20) NOT NULL,
	"text" varchar(300) NOT NULL
);
--> statement-breakpoint
ALTER TABLE "dialogue_cues" ADD COLUMN "extension" varchar(40) DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "scenes" ADD COLUMN "scene_number" varchar(20) DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "scenes" ADD COLUMN "setting" varchar(20) DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "scenes" ADD COLUMN "time_of_day" varchar(60) DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "scenes" ADD COLUMN "transition_in" varchar(60) DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "scenes" ADD COLUMN "transition_out" varchar(60) DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "scene_elements" ADD CONSTRAINT "scene_elements_scene_id_scenes_id_fk" FOREIGN KEY ("scene_id") REFERENCES "public"."scenes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "scene_elements_scene_position_idx" ON "scene_elements" USING btree ("scene_id","position");