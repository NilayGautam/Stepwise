CREATE TABLE "lab_room" (
	"lab_id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"code" text NOT NULL,
	"question" text NOT NULL,
	"answer_hash" text NOT NULL,
	"failed_attempts" integer DEFAULT 0 NOT NULL,
	"locked_at" timestamp with time zone,
	"expires_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "room_session" (
	"id" text PRIMARY KEY NOT NULL,
	"lab_id" text NOT NULL,
	"token_hash" text NOT NULL,
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "lab_room" ADD CONSTRAINT "lab_room_lab_id_lab_id_fk" FOREIGN KEY ("lab_id") REFERENCES "public"."lab"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lab_room" ADD CONSTRAINT "lab_room_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "room_session" ADD CONSTRAINT "room_session_lab_id_lab_room_lab_id_fk" FOREIGN KEY ("lab_id") REFERENCES "public"."lab_room"("lab_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "lab_room_code_idx" ON "lab_room" USING btree ("code");--> statement-breakpoint
CREATE INDEX "lab_room_user_idx" ON "lab_room" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "room_session_token_idx" ON "room_session" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "room_session_lab_idx" ON "room_session" USING btree ("lab_id");