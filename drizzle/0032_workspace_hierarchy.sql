CREATE TABLE "workspaces" (
  "id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
  "name" varchar(200) NOT NULL,
  "personal_owner_id" text,
  "created_by_user_id" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "workspaces_personal_owner_id_unique" UNIQUE ("personal_owner_id"),
  CONSTRAINT "workspaces_personal_owner_id_users_id_fk" FOREIGN KEY ("personal_owner_id") REFERENCES "users"("id") ON DELETE restrict,
  CONSTRAINT "workspaces_created_by_user_id_users_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "users"("id") ON DELETE restrict
);
--> statement-breakpoint
CREATE TABLE "workspace_members" (
  "workspace_id" uuid NOT NULL,
  "user_id" text NOT NULL,
  "is_admin" boolean DEFAULT false NOT NULL,
  "role" varchar(40) DEFAULT 'viewer' NOT NULL,
  "overrides" jsonb DEFAULT '{}'::jsonb NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "workspace_members_workspace_id_user_id_pk" PRIMARY KEY ("workspace_id", "user_id"),
  CONSTRAINT "workspace_members_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE cascade,
  CONSTRAINT "workspace_members_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE "workspace_invitations" (
  "workspace_id" uuid NOT NULL,
  "user_id" text NOT NULL,
  "invited_by_user_id" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "workspace_invitations_workspace_id_user_id_pk" PRIMARY KEY ("workspace_id", "user_id"),
  CONSTRAINT "workspace_invitations_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE cascade,
  CONSTRAINT "workspace_invitations_user_id_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE cascade,
  CONSTRAINT "workspace_invitations_invited_by_user_id_users_id_fk" FOREIGN KEY ("invited_by_user_id") REFERENCES "users"("id") ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX "workspace_members_user_idx" ON "workspace_members" ("user_id");
--> statement-breakpoint
CREATE INDEX "workspace_invitations_user_idx" ON "workspace_invitations" ("user_id");
--> statement-breakpoint
ALTER TABLE "scripts" ADD COLUMN "workspace_id" uuid;
--> statement-breakpoint
ALTER TABLE "script_import_jobs" ADD COLUMN "workspace_id" uuid;
--> statement-breakpoint
INSERT INTO "workspaces" ("name", "personal_owner_id", "created_by_user_id")
SELECT left("name", 185) || '''s workspace', "id", "id" FROM "users";
--> statement-breakpoint
INSERT INTO "workspace_members" ("workspace_id", "user_id", "is_admin", "role", "overrides")
SELECT w."id", u."id", true, coalesce(a."role", 'viewer'), coalesce(a."overrides", '{}'::jsonb)
FROM "users" u JOIN "workspaces" w ON w."personal_owner_id" = u."id"
LEFT JOIN "production_user_access" a ON a."user_id" = u."id";
--> statement-breakpoint
UPDATE "scripts" s SET "workspace_id" = w."id"
FROM "workspaces" w WHERE w."personal_owner_id" = s."owner_user_id";
--> statement-breakpoint
INSERT INTO "workspace_members" ("workspace_id", "user_id", "role", "overrides")
SELECT DISTINCT s."workspace_id", m."user_id", coalesce(a."role", 'viewer'), coalesce(a."overrides", '{}'::jsonb)
FROM "project_members" m JOIN "scripts" s ON s."id" = m."script_id"
LEFT JOIN "production_user_access" a ON a."user_id" = m."user_id"
ON CONFLICT ("workspace_id", "user_id") DO NOTHING;
--> statement-breakpoint
UPDATE "script_import_jobs" j SET "workspace_id" = coalesce(
  (SELECT s."workspace_id" FROM "scripts" s WHERE s."id" = j."target_script_id"),
  (SELECT w."id" FROM "workspaces" w WHERE w."personal_owner_id" = j."user_id")
);
--> statement-breakpoint
ALTER TABLE "scripts" ALTER COLUMN "workspace_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "script_import_jobs" ALTER COLUMN "workspace_id" SET NOT NULL;
--> statement-breakpoint
ALTER TABLE "scripts" ADD CONSTRAINT "scripts_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE cascade;
--> statement-breakpoint
ALTER TABLE "script_import_jobs" ADD CONSTRAINT "script_import_jobs_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE cascade;
