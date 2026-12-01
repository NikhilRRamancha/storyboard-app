-- Create analytics and usage tracking tables
CREATE TABLE "ai_usage_events" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"script_id" uuid,
	"event_type" varchar(50) NOT NULL,
	"model" varchar(100) NOT NULL,
	"input_tokens" integer,
	"output_tokens" integer,
	"duration" integer,
	"success" boolean DEFAULT true NOT NULL,
	"content_length" integer,
	"user_feedback" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE cascade,
	FOREIGN KEY ("script_id") REFERENCES "scripts"("id") ON DELETE set null
);

CREATE INDEX "ai_usage_events_user_idx" ON "ai_usage_events" ("user_id");
CREATE INDEX "ai_usage_events_script_idx" ON "ai_usage_events" ("script_id");
CREATE INDEX "ai_usage_events_created_idx" ON "ai_usage_events" ("created_at");

-- Feature adoption tracking
CREATE TABLE "feature_adoption" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"script_id" uuid,
	"feature" varchar(100) NOT NULL,
	"adoption_date" timestamp with time zone DEFAULT now() NOT NULL,
	"usage_count" integer DEFAULT 1 NOT NULL,
	"last_used_at" timestamp with time zone DEFAULT now() NOT NULL,
	FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE cascade,
	FOREIGN KEY ("script_id") REFERENCES "scripts"("id") ON DELETE set null
);

CREATE INDEX "feature_adoption_user_idx" ON "feature_adoption" ("user_id");
CREATE INDEX "feature_adoption_feature_idx" ON "feature_adoption" ("feature");

-- User feedback on AI-generated content
CREATE TABLE "user_feedback" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"event_id" uuid,
	"rating" integer NOT NULL,
	"comment" text DEFAULT '' NOT NULL,
	"feedback_type" varchar(50) NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE cascade,
	FOREIGN KEY ("event_id") REFERENCES "ai_usage_events"("id") ON DELETE set null
);

CREATE INDEX "user_feedback_user_idx" ON "user_feedback" ("user_id");
CREATE INDEX "user_feedback_event_idx" ON "user_feedback" ("event_id");
