CREATE TABLE "workspace_role_permissions" (
  "workspace_id" uuid NOT NULL,
  "role" varchar(40) NOT NULL,
  "permissions" jsonb NOT NULL,
  CONSTRAINT "workspace_role_permissions_workspace_id_role_pk" PRIMARY KEY ("workspace_id", "role"),
  CONSTRAINT "workspace_role_permissions_workspace_id_workspaces_id_fk" FOREIGN KEY ("workspace_id") REFERENCES "workspaces"("id") ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE "project_member_roles" (
  "script_id" uuid NOT NULL,
  "user_id" text NOT NULL,
  "role" varchar(40) NOT NULL,
  CONSTRAINT "project_member_roles_script_id_user_id_role_pk" PRIMARY KEY ("script_id", "user_id", "role"),
  CONSTRAINT "project_member_roles_member_fk" FOREIGN KEY ("script_id", "user_id") REFERENCES "project_members"("script_id", "user_id") ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO "project_member_roles" ("script_id", "user_id", "role")
SELECT pm."script_id", pm."user_id", wm."role"
FROM "project_members" pm
JOIN "scripts" s ON s."id" = pm."script_id"
JOIN "workspace_members" wm ON wm."workspace_id" = s."workspace_id" AND wm."user_id" = pm."user_id";
