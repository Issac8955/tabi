import { config as loadDotenv } from "dotenv";
import pg from "pg";
import { assertSafeTestDatabaseUrl, resolveSslConfig } from "@/db/config";

loadDotenv({ path: ".env.local", override: false, quiet: true });
loadDotenv({ path: ".env", override: false, quiet: true });

let poolSingleton: pg.Pool | null = null;

function getE2ePool(): pg.Pool {
  const testUrl = assertSafeTestDatabaseUrl(process.env);
  if (!poolSingleton) {
    poolSingleton = new pg.Pool({
      connectionString: testUrl,
      ssl: resolveSslConfig(testUrl),
      max: 2,
    });
  }
  return poolSingleton;
}

export async function truncateAllE2eTables(): Promise<void> {
  const pool = getE2ePool();
  await pool.query(
    'TRUNCATE TABLE notifications, push_subscriptions, user_notification_preferences, trip_transit_legs, trip_day_snapshots, trip_poll_votes, trip_poll_options, trip_polls, itinerary_comments, cash_kitty_contributions, cash_kitties, user_fx_batches, expense_split_presets, itinerary_notes, user_vault_items, packing_template_items, packing_templates, trip_activity_logs, rate_limit_entries, shopping_items, settlements, expense_payers, packing_items, trip_pins, trip_public_shares, trip_tickets, trip_expense_splits, trip_expenses, trip_exchange_rates, itinerary_item_votes, trip_invitations, itinerary_items, trip_days, trip_members, trips, rate_limit, verification, account, session, "user" RESTART IDENTITY CASCADE;',
  );
}

export async function closeE2eDb(): Promise<void> {
  if (poolSingleton) {
    await poolSingleton.end();
    poolSingleton = null;
  }
}
