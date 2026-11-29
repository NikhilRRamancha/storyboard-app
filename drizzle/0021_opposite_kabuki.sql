ALTER TABLE "user_ai_settings" DROP CONSTRAINT "user_ai_settings_pkey";--> statement-breakpoint
ALTER TABLE "user_ai_settings" ADD COLUMN "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL;--> statement-breakpoint
ALTER TABLE "user_ai_settings" ADD COLUMN "priority" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX "user_ai_settings_user_idx" ON "user_ai_settings" ("user_id");
