CREATE TABLE "scene_wardrobe" (
	"scene_id" uuid NOT NULL,
	"character_id" uuid NOT NULL,
	"wardrobe_id" uuid NOT NULL,
	CONSTRAINT "scene_wardrobe_scene_id_character_id_wardrobe_id_pk" PRIMARY KEY("scene_id","character_id","wardrobe_id")
);
--> statement-breakpoint
CREATE TABLE "wardrobe_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"script_id" uuid NOT NULL,
	"name" varchar(200) NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "scene_wardrobe" ADD CONSTRAINT "scene_wardrobe_scene_id_scenes_id_fk" FOREIGN KEY ("scene_id") REFERENCES "public"."scenes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scene_wardrobe" ADD CONSTRAINT "scene_wardrobe_character_id_characters_id_fk" FOREIGN KEY ("character_id") REFERENCES "public"."characters"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scene_wardrobe" ADD CONSTRAINT "scene_wardrobe_wardrobe_id_wardrobe_items_id_fk" FOREIGN KEY ("wardrobe_id") REFERENCES "public"."wardrobe_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wardrobe_items" ADD CONSTRAINT "wardrobe_items_script_id_scripts_id_fk" FOREIGN KEY ("script_id") REFERENCES "public"."scripts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "scene_wardrobe_wardrobe_idx" ON "scene_wardrobe" USING btree ("wardrobe_id");--> statement-breakpoint
CREATE INDEX "wardrobe_items_script_idx" ON "wardrobe_items" USING btree ("script_id");