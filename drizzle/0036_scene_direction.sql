CREATE TABLE "scene_direction_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"scene_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"source_fingerprint" varchar(64) NOT NULL,
	"source" jsonb NOT NULL,
	"crew" jsonb NOT NULL,
	"plan" jsonb,
	"work" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"status" varchar(20) DEFAULT 'pending' NOT NULL,
	"stage" integer DEFAULT 0 NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"error" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "scene_direction_states" (
	"scene_id" uuid PRIMARY KEY NOT NULL,
	"approved_id" uuid,
	"revision" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "scene_direction_jobs" ADD CONSTRAINT "scene_direction_jobs_scene_id_scenes_id_fk" FOREIGN KEY ("scene_id") REFERENCES "public"."scenes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scene_direction_jobs" ADD CONSTRAINT "scene_direction_jobs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scene_direction_states" ADD CONSTRAINT "scene_direction_states_scene_id_scenes_id_fk" FOREIGN KEY ("scene_id") REFERENCES "public"."scenes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scene_direction_states" ADD CONSTRAINT "scene_direction_states_approved_id_scene_direction_jobs_id_fk" FOREIGN KEY ("approved_id") REFERENCES "public"."scene_direction_jobs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "scene_direction_jobs_scene_updated_idx" ON "scene_direction_jobs" USING btree ("scene_id","updated_at");