CREATE TABLE "phone_link" (
	"id" text PRIMARY KEY NOT NULL,
	"lab_id" text NOT NULL,
	"computer" text NOT NULL,
	"token_hash" text NOT NULL,
	"phone_hash" text,
	"phone_agent" text,
	"claimed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_active_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "phone_upload" (
	"id" text PRIMARY KEY NOT NULL,
	"link_id" text NOT NULL,
	"lab_id" text NOT NULL,
	"field_id" text NOT NULL,
	"blob" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "spot_decision" (
	"lab_id" text NOT NULL,
	"field_id" text NOT NULL,
	"decision" text NOT NULL,
	"decided_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "spot_decision_lab_id_field_id_pk" PRIMARY KEY("lab_id","field_id")
);
--> statement-breakpoint
ALTER TABLE "phone_link" ADD CONSTRAINT "phone_link_lab_id_lab_id_fk" FOREIGN KEY ("lab_id") REFERENCES "public"."lab"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "phone_upload" ADD CONSTRAINT "phone_upload_link_id_phone_link_id_fk" FOREIGN KEY ("link_id") REFERENCES "public"."phone_link"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "phone_upload" ADD CONSTRAINT "phone_upload_lab_id_lab_id_fk" FOREIGN KEY ("lab_id") REFERENCES "public"."lab"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "spot_decision" ADD CONSTRAINT "spot_decision_lab_id_lab_id_fk" FOREIGN KEY ("lab_id") REFERENCES "public"."lab"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "phone_link_token_idx" ON "phone_link" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "phone_link_lab_idx" ON "phone_link" USING btree ("lab_id");--> statement-breakpoint
CREATE INDEX "phone_upload_lab_idx" ON "phone_upload" USING btree ("lab_id","created_at");