CREATE TABLE "scene_wardrobe_items" (
	"scene_id" uuid NOT NULL,
	"wardrobe_id" uuid NOT NULL,
	CONSTRAINT "scene_wardrobe_items_scene_id_wardrobe_id_pk" PRIMARY KEY("scene_id","wardrobe_id")
);
--> statement-breakpoint
ALTER TABLE "scene_wardrobe_items" ADD CONSTRAINT "scene_wardrobe_items_scene_id_scenes_id_fk" FOREIGN KEY ("scene_id") REFERENCES "public"."scenes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scene_wardrobe_items" ADD CONSTRAINT "scene_wardrobe_items_wardrobe_id_wardrobe_items_id_fk" FOREIGN KEY ("wardrobe_id") REFERENCES "public"."wardrobe_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "scene_wardrobe_items_wardrobe_idx" ON "scene_wardrobe_items" USING btree ("wardrobe_id");