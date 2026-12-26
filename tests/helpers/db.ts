import path from "node:path";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { closeDb, getDb } from "@/db";
import { assertSafeTestDatabaseUrl } from "@/db/config";

let migrationPromise: Promise<void> | null = null;

export async function ensureTestDbMigrated(): Promise<void> {
  assertSafeTestDatabaseUrl(process.env);

  if (!migrationPromise) {
    const db = getDb();
    migrationPromise = migrate(db, {
      migrationsFolder: path.resolve(process.cwd(), "drizzle"),
    }).catch((err: unknown) => {
      migrationPromise = null;
      throw err;
    });
  }

  await migrationPromise;
}

export async function truncateAllTables(): Promise<void> {
  assertSafeTestDatabaseUrl(process.env);
  const db = getDb();
  await db.execute(
    'TRUNCATE TABLE notifications, push_subscriptions, user_notification_preferences, trip_transit_legs, trip_day_snapshots, trip_poll_votes, trip_poll_options, trip_polls, itinerary_comments, cash_kitty_contributions, cash_kitties, user_fx_batches, expense_split_presets, itinerary_notes, user_vault_items, packing_template_items, packing_templates, trip_activity_logs, rate_limit_entries, shopping_items, settlements, expense_payers, trip_expense_splits, trip_expenses, trip_exchange_rates, packing_items, trip_pins, itinerary_item_votes, trip_invitations, itinerary_items, trip_days, trip_members, trips, rate_limit, verification, account, session, "user" RESTART IDENTITY CASCADE;',
  );
}

export async function closeTestDb(): Promise<void> {
  await closeDb();
}
