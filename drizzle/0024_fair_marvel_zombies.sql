CREATE TABLE "script_import_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"target_script_id" uuid,
	"project_title" varchar(200) NOT NULL,
	"project_type" varchar(20) NOT NULL,
	"episode_subtitle" varchar(200) DEFAULT '' NOT NULL,
	"source_text" text NOT NULL,
	"parsed_scenes" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"use_ai" boolean DEFAULT true NOT NULL,
	"status" varchar(20) DEFAULT 'queued' NOT NULL,
	"total_scenes" integer NOT NULL,
	"completed_scenes" integer DEFAULT 0 NOT NULL,
	"error" text DEFAULT '' NOT NULL,
	"result_script_id" uuid,
	"result_episode_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "script_import_jobs" ADD CONSTRAINT "script_import_jobs_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "script_import_jobs" ADD CONSTRAINT "script_import_jobs_target_script_id_scripts_id_fk" FOREIGN KEY ("target_script_id") REFERENCES "public"."scripts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "script_import_jobs" ADD CONSTRAINT "script_import_jobs_result_script_id_scripts_id_fk" FOREIGN KEY ("result_script_id") REFERENCES "public"."scripts"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "script_import_jobs" ADD CONSTRAINT "script_import_jobs_result_episode_id_episodes_id_fk" FOREIGN KEY ("result_episode_id") REFERENCES "public"."episodes"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "script_import_jobs_queue_idx" ON "script_import_jobs" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "script_import_jobs_user_idx" ON "script_import_jobs" USING btree ("user_id","created_at");