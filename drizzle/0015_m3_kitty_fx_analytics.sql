CREATE TABLE "cash_kitties" (
	"id" text PRIMARY KEY NOT NULL,
	"trip_id" text NOT NULL,
	"name" text NOT NULL,
	"currency" text NOT NULL,
	"custodian_user_id" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cash_kitties_currency_format" CHECK ("cash_kitties"."currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "cash_kitties_name_length_check" CHECK (char_length("cash_kitties"."name") BETWEEN 1 AND 100)
);
--> statement-breakpoint
CREATE TABLE "cash_kitty_contributions" (
	"id" text PRIMARY KEY NOT NULL,
	"trip_id" text NOT NULL,
	"kitty_id" text NOT NULL,
	"contributor_user_id" text NOT NULL,
	"amount_minor" bigint NOT NULL,
	"note" text,
	"contributed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "cash_kitty_contributions_amount_positive" CHECK ("cash_kitty_contributions"."amount_minor" > 0)
);
--> statement-breakpoint
CREATE TABLE "expense_split_presets" (
	"id" text PRIMARY KEY NOT NULL,
	"trip_id" text NOT NULL,
	"name" text NOT NULL,
	"split_mode" text DEFAULT 'equal' NOT NULL,
	"member_weights" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "expense_split_presets_split_mode_check" CHECK ("expense_split_presets"."split_mode" IN ('equal', 'ratio', 'exact')),
	CONSTRAINT "expense_split_presets_name_length_check" CHECK (char_length("expense_split_presets"."name") BETWEEN 1 AND 80)
);
--> statement-breakpoint
CREATE TABLE "user_fx_batches" (
	"id" text PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"trip_id" text,
	"base_currency" text NOT NULL,
	"target_currency" text NOT NULL,
	"base_amount_minor" bigint NOT NULL,
	"target_amount_minor" bigint NOT NULL,
	"exchanged_on" date NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "user_fx_batches_base_amount_positive" CHECK ("user_fx_batches"."base_amount_minor" > 0),
	CONSTRAINT "user_fx_batches_target_amount_positive" CHECK ("user_fx_batches"."target_amount_minor" > 0),
	CONSTRAINT "user_fx_batches_base_currency_format" CHECK ("user_fx_batches"."base_currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "user_fx_batches_target_currency_format" CHECK ("user_fx_batches"."target_currency" ~ '^[A-Z]{3}$'),
	CONSTRAINT "user_fx_batches_currencies_distinct" CHECK ("user_fx_batches"."base_currency" <> "user_fx_batches"."target_currency")
);
--> statement-breakpoint
ALTER TABLE "trip_expenses" ADD COLUMN "kitty_id" text;--> statement-breakpoint
ALTER TABLE "cash_kitties" ADD CONSTRAINT "cash_kitties_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_kitties" ADD CONSTRAINT "cash_kitties_custodian_user_id_user_id_fk" FOREIGN KEY ("custodian_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_kitty_contributions" ADD CONSTRAINT "cash_kitty_contributions_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_kitty_contributions" ADD CONSTRAINT "cash_kitty_contributions_kitty_id_cash_kitties_id_fk" FOREIGN KEY ("kitty_id") REFERENCES "public"."cash_kitties"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cash_kitty_contributions" ADD CONSTRAINT "cash_kitty_contributions_contributor_user_id_user_id_fk" FOREIGN KEY ("contributor_user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "expense_split_presets" ADD CONSTRAINT "expense_split_presets_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_fx_batches" ADD CONSTRAINT "user_fx_batches_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "user_fx_batches" ADD CONSTRAINT "user_fx_batches_trip_id_trips_id_fk" FOREIGN KEY ("trip_id") REFERENCES "public"."trips"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "cash_kitties_trip_idx" ON "cash_kitties" USING btree ("trip_id");--> statement-breakpoint
CREATE INDEX "cash_kitty_contributions_trip_idx" ON "cash_kitty_contributions" USING btree ("trip_id");--> statement-breakpoint
CREATE INDEX "cash_kitty_contributions_kitty_idx" ON "cash_kitty_contributions" USING btree ("kitty_id");--> statement-breakpoint
CREATE INDEX "expense_split_presets_trip_idx" ON "expense_split_presets" USING btree ("trip_id");--> statement-breakpoint
CREATE INDEX "user_fx_batches_user_idx" ON "user_fx_batches" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "user_fx_batches_trip_idx" ON "user_fx_batches" USING btree ("trip_id");--> statement-breakpoint
ALTER TABLE "trip_expenses" ADD CONSTRAINT "trip_expenses_kitty_id_cash_kitties_id_fk" FOREIGN KEY ("kitty_id") REFERENCES "public"."cash_kitties"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "trip_expenses_kitty_idx" ON "trip_expenses" USING btree ("kitty_id");--> statement-breakpoint
ALTER TABLE "trip_expenses" ADD CONSTRAINT "trip_expenses_kitty_not_personal" CHECK (NOT ("trip_expenses"."kitty_id" IS NOT NULL AND "trip_expenses"."is_personal" = true));