CREATE TABLE "trip_public_shares" (
	"id" text PRIMARY KEY NOT NULL,
	"trip_id" text NOT NULL,
	"created_by_user_id" text NOT NULL,
	"token_hash" text NOT NULL,
	"revoked_at" timestamp,
	"clone_count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "trip_public_shares_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "trip_public_shares_clone_count_non_negative" CHECK ("trip_public_shares"."clone_count" >= 0)
);
--> statement-breakpoint
ALTER TABLE "trip_public_shares" ADD CONSTRAINT "trip_public_shares_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_public_shares" ADD CONSTRAINT "trip_public_shares_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "trip_public_shares_trip_idx" ON "trip_public_shares" USING btree ("trip_id");--> statement-breakpoint
CREATE UNIQUE INDEX "trip_public_shares_active_trip_unique" ON "trip_public_shares" USING btree ("trip_id") WHERE "trip_public_shares"."revoked_at" IS NULL;