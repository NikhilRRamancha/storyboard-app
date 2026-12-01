-- Create chat session management tables
CREATE TABLE "chat_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"script_id" uuid NOT NULL,
	"project_name" varchar(200) NOT NULL,
	"archived" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE cascade,
	FOREIGN KEY ("script_id") REFERENCES "scripts"("id") ON DELETE cascade
);

CREATE INDEX "chat_sessions_user_script_idx" ON "chat_sessions" ("user_id","script_id");
CREATE INDEX "chat_sessions_user_updated_idx" ON "chat_sessions" ("user_id","updated_at");

-- Extended chat messages with metadata
CREATE TABLE "chat_messages_extended" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"chat_session_id" uuid NOT NULL,
	"role" varchar(12) NOT NULL,
	"content" text NOT NULL,
	"tokens" integer,
	"metadata" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	FOREIGN KEY ("chat_session_id") REFERENCES "chat_sessions"("id") ON DELETE cascade
);

CREATE INDEX "chat_messages_extended_session_idx" ON "chat_messages_extended" ("chat_session_id");
CREATE INDEX "chat_messages_extended_created_idx" ON "chat_messages_extended" ("chat_session_id","created_at");

-- Context snapshots for conversation compression
CREATE TABLE "chat_context_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"chat_session_id" uuid NOT NULL,
	"snapshot_at" timestamp with time zone NOT NULL,
	"project_context" jsonb NOT NULL,
	"summarized_history" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	FOREIGN KEY ("chat_session_id") REFERENCES "chat_sessions"("id") ON DELETE cascade
);

CREATE INDEX "chat_context_snapshots_session_idx" ON "chat_context_snapshots" ("chat_session_id");
