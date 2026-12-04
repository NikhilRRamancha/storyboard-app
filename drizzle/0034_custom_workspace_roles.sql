ALTER TABLE "workspace_role_permissions" ADD COLUMN "name" varchar(100);
--> statement-breakpoint
CREATE UNIQUE INDEX "workspace_role_permissions_workspace_name_unique"
ON "workspace_role_permissions" ("workspace_id", lower("name"))
WHERE "name" IS NOT NULL;
