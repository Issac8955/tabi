CREATE TABLE "trip_invitations" (
	"id" text PRIMARY KEY NOT NULL,
	"trip_id" text NOT NULL,
	"invited_by_user_id" text NOT NULL,
	"role" "trip_role" NOT NULL,
	"token_hash" text NOT NULL,
	"expires_at" timestamp NOT NULL,
	"accepted_at" timestamp,
	"accepted_by_user_id" text,
	"revoked_at" timestamp,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "trip_invitations_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "trip_invitations_role_check" CHECK ("trip_invitations"."role" IN ('editor', 'viewer')),
	CONSTRAINT "trip_invitations_expiry_check" CHECK ("trip_invitations"."expires_at" > "trip_invitations"."created_at"),
	CONSTRAINT "trip_invitations_accept_revoke_exclusive" CHECK (NOT ("trip_invitations"."accepted_at" IS NOT NULL AND "trip_invitations"."revoked_at" IS NOT NULL))
);
--> statement-breakpoint
ALTER TABLE "trip_invitations" ADD CONSTRAINT "trip_invitations_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_invitations" ADD CONSTRAINT "trip_invitations_invited_by_user_id_user_id_fk" FOREIGN KEY ("invited_by_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_invitations" ADD CONSTRAINT "trip_invitations_accepted_by_user_id_user_id_fk" FOREIGN KEY ("accepted_by_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "trip_invitations_trip_idx" ON "trip_invitations" USING btree ("trip_id");