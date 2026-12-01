ALTER TABLE "scenes" ADD COLUMN "camera" varchar(120) DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "scripts" ADD COLUMN "camera" varchar(120) DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "scripts" ADD COLUMN "lens" varchar(120) DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "scripts" ADD COLUMN "picture_format" varchar(120) DEFAULT '' NOT NULL;