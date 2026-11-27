CREATE TABLE "episodes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"script_id" uuid NOT NULL,
	"title" varchar(120) NOT NULL,
	"position" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "acts" ADD COLUMN "episode_id" uuid;--> statement-breakpoint
ALTER TABLE "episodes" ADD CONSTRAINT "episodes_script_id_scripts_id_fk" FOREIGN KEY ("script_id") REFERENCES "public"."scripts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "episodes_script_position_idx" ON "episodes" USING btree ("script_id","position");--> statement-breakpoint
ALTER TABLE "acts" ADD CONSTRAINT "acts_episode_id_episodes_id_fk" FOREIGN KEY ("episode_id") REFERENCES "public"."episodes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
INSERT INTO "episodes" ("id", "script_id", "title", "position")
SELECT "acts"."id", "acts"."script_id", "acts"."title", "acts"."position"
FROM "acts"
INNER JOIN "scripts" ON "scripts"."id" = "acts"."script_id"
WHERE "scripts"."project_type" = 'drama';--> statement-breakpoint
UPDATE "acts"
SET "episode_id" = "acts"."id", "title" = 'Act 1', "position" = 0
FROM "scripts"
WHERE "scripts"."id" = "acts"."script_id"
  AND "scripts"."project_type" = 'drama';