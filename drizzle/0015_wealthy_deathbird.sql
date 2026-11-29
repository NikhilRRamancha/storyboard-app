CREATE TABLE "wardrobe_outfit_items" (
	"outfit_id" uuid NOT NULL,
	"wardrobe_id" uuid NOT NULL,
	CONSTRAINT "wardrobe_outfit_items_outfit_id_wardrobe_id_pk" PRIMARY KEY("outfit_id","wardrobe_id")
);
--> statement-breakpoint
CREATE TABLE "wardrobe_outfits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"scene_id" uuid NOT NULL,
	"name" varchar(200) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "wardrobe_outfit_items" ADD CONSTRAINT "wardrobe_outfit_items_outfit_id_wardrobe_outfits_id_fk" FOREIGN KEY ("outfit_id") REFERENCES "public"."wardrobe_outfits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wardrobe_outfit_items" ADD CONSTRAINT "wardrobe_outfit_items_wardrobe_id_wardrobe_items_id_fk" FOREIGN KEY ("wardrobe_id") REFERENCES "public"."wardrobe_items"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "wardrobe_outfits" ADD CONSTRAINT "wardrobe_outfits_scene_id_scenes_id_fk" FOREIGN KEY ("scene_id") REFERENCES "public"."scenes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "wardrobe_outfit_items_wardrobe_idx" ON "wardrobe_outfit_items" USING btree ("wardrobe_id");--> statement-breakpoint
CREATE INDEX "wardrobe_outfits_scene_idx" ON "wardrobe_outfits" USING btree ("scene_id");