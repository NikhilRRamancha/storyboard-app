-- Create writing style and dialogue enhancement tables
CREATE TABLE "writing_style_presets" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"script_id" uuid,
	"name" varchar(120) NOT NULL,
	"description" text DEFAULT '' NOT NULL,
	"tone_preferences" jsonb NOT NULL,
	"pacing_preferences" jsonb NOT NULL,
	"narrative_voice" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"character_voice_defaults" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"is_public" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE cascade,
	FOREIGN KEY ("script_id") REFERENCES "scripts"("id") ON DELETE cascade
);

CREATE INDEX "writing_style_presets_user_idx" ON "writing_style_presets" ("user_id");
CREATE INDEX "writing_style_presets_script_idx" ON "writing_style_presets" ("script_id");

-- Character voice profiles for dialogue generation
CREATE TABLE "dialogue_voice_profiles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"character_id" uuid NOT NULL,
	"vocabulary" text[] DEFAULT ARRAY[]::text[] NOT NULL,
	"speech_patterns" text[] DEFAULT ARRAY[]::text[] NOT NULL,
	"emotional_markers" text[] DEFAULT ARRAY[]::text[] NOT NULL,
	"archetype_roles" text[] DEFAULT ARRAY[]::text[] NOT NULL,
	"dialect" varchar(100) DEFAULT '' NOT NULL,
	"age" integer,
	"education" varchar(50),
	"socioeconomic_class" varchar(100),
	"training_notes" text DEFAULT '' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	FOREIGN KEY ("character_id") REFERENCES "characters"("id") ON DELETE cascade
);

CREATE INDEX "dialogue_voice_profiles_character_idx" ON "dialogue_voice_profiles" ("character_id");
