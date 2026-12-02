ALTER TABLE "scripts" ADD COLUMN "ai_video" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "scenes" ADD COLUMN "visual_blueprint" jsonb DEFAULT '{}'::jsonb NOT NULL;
