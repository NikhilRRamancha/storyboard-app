CREATE TABLE "call_sheets" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "script_id" uuid NOT NULL REFERENCES "scripts"("id") ON DELETE CASCADE,
  "episode_id" uuid REFERENCES "episodes"("id") ON DELETE CASCADE,
  "data" jsonb NOT NULL,
  "revision" integer DEFAULT 1 NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "call_sheets_project_unique" ON "call_sheets" ("script_id") WHERE "episode_id" IS NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX "call_sheets_episode_unique" ON "call_sheets" ("episode_id") WHERE "episode_id" IS NOT NULL;
