CREATE TABLE "expense_payers" (
	"id" text PRIMARY KEY NOT NULL,
	"expense_id" text NOT NULL,
	"user_id" text NOT NULL,
	"amount_minor" bigint NOT NULL,
	CONSTRAINT "expense_payers_amount_positive" CHECK ("expense_payers"."amount_minor" > 0)
);
--> statement-breakpoint
CREATE TABLE "settlements" (
	"id" text PRIMARY KEY NOT NULL,
	"trip_id" text NOT NULL,
	"from_user_id" text NOT NULL,
	"to_user_id" text NOT NULL,
	"amount_minor" bigint NOT NULL,
	"currency" text NOT NULL,
	"settled_at" timestamp with time zone DEFAULT now() NOT NULL,
	"note" text,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "settlements_distinct_users" CHECK ("settlements"."from_user_id" <> "settlements"."to_user_id"),
	CONSTRAINT "settlements_amount_positive" CHECK ("settlements"."amount_minor" > 0),
	CONSTRAINT "settlements_currency_format" CHECK ("settlements"."currency" ~ '^[A-Z]{3}$')
);
--> statement-breakpoint
ALTER TABLE "trip_expenses" DROP CONSTRAINT "trip_expenses_rate_positive";--> statement-breakpoint
ALTER TABLE "trip_expenses" ALTER COLUMN "exchange_rate_micros" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "trip_expenses" ALTER COLUMN "split_mode" SET DATA TYPE text USING CASE WHEN "split_mode"::text = 'custom' THEN 'exact' ELSE "split_mode"::text END;--> statement-breakpoint
ALTER TABLE "trip_expenses" ALTER COLUMN "split_mode" SET DEFAULT 'equal';--> statement-breakpoint
ALTER TABLE "trip_expense_splits" ADD COLUMN "split_weight" double precision;--> statement-breakpoint
ALTER TABLE "trip_expenses" ADD COLUMN "exchange_rate_override" double precision;--> statement-breakpoint
ALTER TABLE "trip_expenses" ADD COLUMN "tax_or_service_minor" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "trip_expenses" ADD COLUMN "is_personal" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "trips" ADD COLUMN "locked_fx_rates" jsonb;--> statement-breakpoint
ALTER TABLE "trips" ADD COLUMN "budget_limit_minor" bigint;--> statement-breakpoint
ALTER TABLE "expense_payers" ADD CONSTRAINT "expense_payers_expense_id_trip_expenses_id_fk" FOREIGN KEY ("expense_id") REFERENCES "public"."trip_expenses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_payers" ADD CONSTRAINT "expense_payers_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_from_user_id_user_id_fk" FOREIGN KEY ("from_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_to_user_id_user_id_fk" FOREIGN KEY ("to_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "settlements" ADD CONSTRAINT "settlements_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "expense_payers_expense_user_unique" ON "expense_payers" USING btree ("expense_id","user_id");--> statement-breakpoint
CREATE INDEX "expense_payers_expense_idx" ON "expense_payers" USING btree ("expense_id");--> statement-breakpoint
CREATE INDEX "settlements_trip_currency_idx" ON "settlements" USING btree ("trip_id","currency");--> statement-breakpoint
CREATE INDEX "trip_expenses_trip_personal_creator_idx" ON "trip_expenses" USING btree ("trip_id","is_personal","created_by_user_id");--> statement-breakpoint
ALTER TABLE "trip_expense_splits" ADD CONSTRAINT "trip_expense_splits_weight_positive" CHECK (("trip_expense_splits"."split_weight" IS NULL OR "trip_expense_splits"."split_weight" > 0));--> statement-breakpoint
ALTER TABLE "trip_expenses" ADD CONSTRAINT "trip_expenses_exchange_rate_override_positive" CHECK (("trip_expenses"."exchange_rate_override" IS NULL OR "trip_expenses"."exchange_rate_override" > 0));--> statement-breakpoint
ALTER TABLE "trip_expenses" ADD CONSTRAINT "trip_expenses_tax_or_service_non_negative" CHECK ("trip_expenses"."tax_or_service_minor" >= 0);--> statement-breakpoint
ALTER TABLE "trip_expenses" ADD CONSTRAINT "trip_expenses_split_mode_check" CHECK ("trip_expenses"."split_mode" IN ('equal', 'ratio', 'exact'));--> statement-breakpoint
ALTER TABLE "trip_expenses" ADD CONSTRAINT "trip_expenses_rate_positive" CHECK (("trip_expenses"."exchange_rate_micros" IS NULL OR "trip_expenses"."exchange_rate_micros" > 0));--> statement-breakpoint
ALTER TABLE "trips" ADD CONSTRAINT "trips_budget_limit_non_negative" CHECK (("trips"."budget_limit_minor" IS NULL OR "trips"."budget_limit_minor" >= 0));--> statement-breakpoint
DROP TYPE "public"."expense_split_mode";