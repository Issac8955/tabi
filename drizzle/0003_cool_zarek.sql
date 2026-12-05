CREATE TYPE "public"."expense_split_mode" AS ENUM('equal', 'custom');--> statement-breakpoint
CREATE TABLE "trip_exchange_rates" (
	"id" text PRIMARY KEY NOT NULL,
	"trip_id" text NOT NULL,
	"currency" text NOT NULL,
	"rate_to_base_micros" bigint NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "trip_exchange_rates_positive" CHECK ("trip_exchange_rates"."rate_to_base_micros" > 0),
	CONSTRAINT "trip_exchange_rates_currency_format" CHECK ("trip_exchange_rates"."currency" ~ '^[A-Z]{3}$')
);
--> statement-breakpoint
CREATE TABLE "trip_expense_splits" (
	"id" text PRIMARY KEY NOT NULL,
	"trip_id" text NOT NULL,
	"expense_id" text NOT NULL,
	"user_id" text NOT NULL,
	"share_minor" bigint NOT NULL,
	"base_share_minor" bigint NOT NULL,
	"created_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "trip_expense_splits_share_non_negative" CHECK ("trip_expense_splits"."share_minor" >= 0),
	CONSTRAINT "trip_expense_splits_base_share_non_negative" CHECK ("trip_expense_splits"."base_share_minor" >= 0)
);
--> statement-breakpoint
CREATE TABLE "trip_expenses" (
	"id" text PRIMARY KEY NOT NULL,
	"trip_id" text NOT NULL,
	"itinerary_item_id" text,
	"paid_by_user_id" text NOT NULL,
	"created_by_user_id" text NOT NULL,
	"title" text NOT NULL,
	"category" "itinerary_category" DEFAULT 'other' NOT NULL,
	"expense_date" date NOT NULL,
	"currency" text NOT NULL,
	"amount_minor" bigint NOT NULL,
	"exchange_rate_micros" bigint NOT NULL,
	"base_amount_minor" bigint NOT NULL,
	"split_mode" "expense_split_mode" NOT NULL,
	"notes" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "trip_expenses_amount_positive" CHECK ("trip_expenses"."amount_minor" > 0),
	CONSTRAINT "trip_expenses_rate_positive" CHECK ("trip_expenses"."exchange_rate_micros" > 0),
	CONSTRAINT "trip_expenses_base_amount_non_negative" CHECK ("trip_expenses"."base_amount_minor" >= 0),
	CONSTRAINT "trip_expenses_currency_format" CHECK ("trip_expenses"."currency" ~ '^[A-Z]{3}$')
);
--> statement-breakpoint
ALTER TABLE "trip_exchange_rates" ADD CONSTRAINT "trip_exchange_rates_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_expense_splits" ADD CONSTRAINT "trip_expense_splits_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_expense_splits" ADD CONSTRAINT "trip_expense_splits_expense_id_trip_expenses_id_fk" FOREIGN KEY ("expense_id") REFERENCES "public"."trip_expenses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_expense_splits" ADD CONSTRAINT "trip_expense_splits_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_expenses" ADD CONSTRAINT "trip_expenses_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_expenses" ADD CONSTRAINT "trip_expenses_itinerary_item_id_itinerary_items_id_fk" FOREIGN KEY ("itinerary_item_id") REFERENCES "public"."itinerary_items"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_expenses" ADD CONSTRAINT "trip_expenses_paid_by_user_id_user_id_fk" FOREIGN KEY ("paid_by_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "trip_expenses" ADD CONSTRAINT "trip_expenses_created_by_user_id_user_id_fk" FOREIGN KEY ("created_by_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "trip_exchange_rates_trip_currency_unique" ON "trip_exchange_rates" USING btree ("trip_id","currency");--> statement-breakpoint
CREATE UNIQUE INDEX "trip_expense_splits_expense_user_unique" ON "trip_expense_splits" USING btree ("expense_id","user_id");--> statement-breakpoint
CREATE INDEX "trip_expense_splits_trip_idx" ON "trip_expense_splits" USING btree ("trip_id");--> statement-breakpoint
CREATE INDEX "trip_expense_splits_expense_idx" ON "trip_expense_splits" USING btree ("expense_id");--> statement-breakpoint
CREATE INDEX "trip_expenses_trip_date_idx" ON "trip_expenses" USING btree ("trip_id","expense_date");--> statement-breakpoint
CREATE INDEX "trip_expenses_itinerary_item_idx" ON "trip_expenses" USING btree ("itinerary_item_id");