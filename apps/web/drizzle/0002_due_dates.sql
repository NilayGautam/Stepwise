ALTER TABLE "lab" ADD COLUMN "due_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "lab" ADD COLUMN "due_time_zone" text;--> statement-breakpoint
ALTER TABLE "lab" ADD COLUMN "remind_before_due" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "lab" ADD COLUMN "reminder_sent_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "lab_due_idx" ON "lab" USING btree ("due_at");