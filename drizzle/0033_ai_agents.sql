CREATE SCHEMA IF NOT EXISTS "storyboard_ai";
--> statement-breakpoint
CREATE TABLE "storyboard_ai"."agents" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"owner_user_id" text NOT NULL,
	"name" varchar(100) NOT NULL,
	"role" varchar(80) NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"instructions" text DEFAULT '' NOT NULL,
	"skills" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"preferences" jsonb DEFAULT '{"cameraPosition":"","lens":"","framing":"","cameraMovement":"","lighting":"","composition":""}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "storyboard_ai"."project_agent_assignments" (
	"script_id" uuid NOT NULL,
	"agent_id" uuid NOT NULL,
	"assigned_by_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_agent_assignments_script_id_agent_id_pk" PRIMARY KEY("script_id","agent_id")
);
--> statement-breakpoint
ALTER TABLE "storyboard_ai"."agents" ADD CONSTRAINT "agents_owner_user_id_users_id_fk" FOREIGN KEY ("owner_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "storyboard_ai"."project_agent_assignments" ADD CONSTRAINT "project_agent_assignments_script_id_scripts_id_fk" FOREIGN KEY ("script_id") REFERENCES "public"."scripts"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "storyboard_ai"."project_agent_assignments" ADD CONSTRAINT "project_agent_assignments_agent_id_agents_id_fk" FOREIGN KEY ("agent_id") REFERENCES "storyboard_ai"."agents"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "storyboard_ai"."project_agent_assignments" ADD CONSTRAINT "project_agent_assignments_assigned_by_user_id_users_id_fk" FOREIGN KEY ("assigned_by_user_id") REFERENCES "public"."users"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "storyboard_ai_agents_owner_updated_idx" ON "storyboard_ai"."agents" USING btree ("owner_user_id","updated_at");
--> statement-breakpoint
CREATE INDEX "storyboard_ai_project_agents_agent_idx" ON "storyboard_ai"."project_agent_assignments" USING btree ("agent_id");
