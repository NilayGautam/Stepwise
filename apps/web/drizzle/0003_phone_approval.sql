CREATE TABLE "device_pairing" (
	"id" text PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"token_hash" text NOT NULL,
	"user_agent" text,
	"approved_lab_id" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "room_session" DROP CONSTRAINT "room_session_lab_id_lab_room_lab_id_fk";
--> statement-breakpoint
ALTER TABLE "room_session" ADD COLUMN "via" text DEFAULT 'code' NOT NULL;--> statement-breakpoint
ALTER TABLE "device_pairing" ADD CONSTRAINT "device_pairing_approved_lab_id_lab_id_fk" FOREIGN KEY ("approved_lab_id") REFERENCES "public"."lab"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "device_pairing_code_idx" ON "device_pairing" USING btree ("code");--> statement-breakpoint
ALTER TABLE "room_session" ADD CONSTRAINT "room_session_lab_id_lab_id_fk" FOREIGN KEY ("lab_id") REFERENCES "public"."lab"("id") ON DELETE cascade ON UPDATE no action;