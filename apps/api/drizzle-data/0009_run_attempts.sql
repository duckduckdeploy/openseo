ALTER TABLE "ai_runs" ADD COLUMN "attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "geo_grids" ADD COLUMN "attempts" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "rank_runs" ADD COLUMN "attempts" integer DEFAULT 0 NOT NULL;