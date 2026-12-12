import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { getDb } from "@/db";
import {
  expensePayers,
  itineraryItems,
  packingItems,
  settlements,
  shoppingItems,
  tripDays,
  tripExpenseSplits,
  tripExpenses,
  tripPins,
  trips,
  tripTickets,
} from "@/db/schema";
import { AppError } from "./errors";
import { requireTripRole } from "./permissions";

export type TripBackupTicket = typeof tripTickets.$inferSelect;
export type TripBackupPacking = typeof packingItems.$inferSelect;
export type TripBackupShopping = typeof shoppingItems.$inferSelect;
export type TripBackupSettlement = typeof settlements.$inferSelect;
export type TripBackupExpenseRow = typeof tripExpenses.$inferSelect;
export type TripBackupPayerRow = typeof expensePayers.$inferSelect;
export type TripBackupSplitRow = typeof tripExpenseSplits.$inferSelect;

export interface TripBackupExpense extends TripBackupExpenseRow {
  payers: TripBackupPayerRow[];
  splits: TripBackupSplitRow[];
}

export interface TripJsonBackupPayload {
  exportedAt: string;
  schemaVersion: "2.0";
  trip: typeof trips.$inferSelect;
  days: Array<typeof tripDays.$inferSelect>;
  items: Array<typeof itineraryItems.$inferSelect>;
  pins: Array<typeof tripPins.$inferSelect>;
  sharedTickets: TripBackupTicket[];
  privateTickets: TripBackupTicket[];
  sharedPacking: TripBackupPacking[];
  personalPacking: TripBackupPacking[];
  sharedShopping: TripBackupShopping[];
  personalShopping: TripBackupShopping[];
  expenses: TripBackupExpense[];
  settlements: TripBackupSettlement[];
  personalExpenses: TripBackupExpense[];
}

export interface BuildTripJsonBackupParams {
  ownerUserId: string;
  exportedAt?: string;
  trip: typeof trips.$inferSelect;
  days: Array<typeof tripDays.$inferSelect>;
  items: Array<typeof itineraryItems.$inferSelect>;
  pins: Array<typeof tripPins.$inferSelect>;
  tickets: TripBackupTicket[];
  packing: TripBackupPacking[];
  shopping: TripBackupShopping[];
  expenses: TripBackupExpenseRow[];
  expensePayers: TripBackupPayerRow[];
  expenseSplits: TripBackupSplitRow[];
  settlements: TripBackupSettlement[];
}

/**
 * Pure defensive backup builder.
 * Strictly strips all private tickets, personal packing/shopping items,
 * and personal expenses belonging to users other than `ownerUserId`.
 */
export function buildTripJsonBackupPayload(
  params: BuildTripJsonBackupParams,
): TripJsonBackupPayload {
  const sharedTickets = params.tickets.filter(
    (t) => t.tripId === params.trip.id && t.visibility === "shared",
  );
  const privateTickets = params.tickets.filter(
    (t) =>
      t.tripId === params.trip.id &&
      t.visibility === "private" &&
      t.createdByUserId === params.ownerUserId,
  );

  const sharedPacking = params.packing.filter(
    (p) => p.tripId === params.trip.id && p.scope === "shared",
  );
  const personalPacking = params.packing.filter(
    (p) =>
      p.tripId === params.trip.id &&
      p.scope === "personal" &&
      p.ownerUserId === params.ownerUserId,
  );

  const sharedShopping = params.shopping.filter(
    (s) => s.tripId === params.trip.id && s.scope === "shared",
  );
  const personalShopping = params.shopping.filter(
    (s) =>
      s.tripId === params.trip.id &&
      s.scope === "personal" &&
      s.ownerUserId === params.ownerUserId,
  );

  const payersByExpenseId = new Map<string, TripBackupPayerRow[]>();
  for (const payer of params.expensePayers) {
    const existing = payersByExpenseId.get(payer.expenseId) ?? [];
    existing.push(payer);
    payersByExpenseId.set(payer.expenseId, existing);
  }

  const splitsByExpenseId = new Map<string, TripBackupSplitRow[]>();
  for (const split of params.expenseSplits) {
    const existing = splitsByExpenseId.get(split.expenseId) ?? [];
    existing.push(split);
    splitsByExpenseId.set(split.expenseId, existing);
  }

  const attachRelations = (row: TripBackupExpenseRow): TripBackupExpense => ({
    ...row,
    payers: payersByExpenseId.get(row.id) ?? [],
    splits: splitsByExpenseId.get(row.id) ?? [],
  });

  const groupExpenses = params.expenses
    .filter((e) => e.tripId === params.trip.id && !e.isPersonal)
    .map(attachRelations);

  const personalExpenses = params.expenses
    .filter(
      (e) =>
        e.tripId === params.trip.id &&
        e.isPersonal &&
        e.createdByUserId === params.ownerUserId,
    )
    .map(attachRelations);

  return {
    exportedAt: params.exportedAt ?? new Date().toISOString(),
    schemaVersion: "2.0",
    trip: params.trip,
    days: params.days,
    items: params.items,
    pins: params.pins,
    sharedTickets,
    privateTickets,
    sharedPacking,
    personalPacking,
    sharedShopping,
    personalShopping,
    expenses: groupExpenses,
    settlements: params.settlements.filter((s) => s.tripId === params.trip.id),
    personalExpenses,
  };
}

/**
 * Exports a complete trip JSON backup for the trip owner ONLY.
 * SQL-level filtering guarantees other members' private/personal items are never even fetched.
 */
export async function exportTripJsonBackup(
  userId: string,
  tripId: string,
): Promise<TripJsonBackupPayload> {
  await requireTripRole(userId, tripId, ["owner"], { allowArchived: true });
  const db = getDb();

  const [
    [trip],
    days,
    items,
    pins,
    sharedTickets,
    privateTickets,
    sharedPacking,
    personalPacking,
    sharedShopping,
    personalShopping,
    groupExpenses,
    personalExpenses,
    tripSettlements,
  ] = await Promise.all([
    db.select().from(trips).where(eq(trips.id, tripId)).limit(1),
    db
      .select()
      .from(tripDays)
      .where(eq(tripDays.tripId, tripId))
      .orderBy(asc(tripDays.dayNumber)),
    db
      .select()
      .from(itineraryItems)
      .where(eq(itineraryItems.tripId, tripId))
      .orderBy(asc(itineraryItems.sortOrder), asc(itineraryItems.createdAt)),
    db
      .select()
      .from(tripPins)
      .where(eq(tripPins.tripId, tripId))
      .orderBy(asc(tripPins.createdAt)),
    db
      .select()
      .from(tripTickets)
      .where(
        and(eq(tripTickets.tripId, tripId), eq(tripTickets.visibility, "shared")),
      )
      .orderBy(asc(tripTickets.eventDate), asc(tripTickets.createdAt)),
    db
      .select()
      .from(tripTickets)
      .where(
        and(
          eq(tripTickets.tripId, tripId),
          eq(tripTickets.visibility, "private"),
          eq(tripTickets.createdByUserId, userId),
        ),
      )
      .orderBy(asc(tripTickets.eventDate), asc(tripTickets.createdAt)),
    db
      .select()
      .from(packingItems)
      .where(
        and(eq(packingItems.tripId, tripId), eq(packingItems.scope, "shared")),
      )
      .orderBy(asc(packingItems.sortOrder), asc(packingItems.createdAt)),
    db
      .select()
      .from(packingItems)
      .where(
        and(
          eq(packingItems.tripId, tripId),
          eq(packingItems.scope, "personal"),
          eq(packingItems.ownerUserId, userId),
        ),
      )
      .orderBy(asc(packingItems.sortOrder), asc(packingItems.createdAt)),
    db
      .select()
      .from(shoppingItems)
      .where(
        and(eq(shoppingItems.tripId, tripId), eq(shoppingItems.scope, "shared")),
      )
      .orderBy(asc(shoppingItems.sortOrder), asc(shoppingItems.createdAt)),
    db
      .select()
      .from(shoppingItems)
      .where(
        and(
          eq(shoppingItems.tripId, tripId),
          eq(shoppingItems.scope, "personal"),
          eq(shoppingItems.ownerUserId, userId),
        ),
      )
      .orderBy(asc(shoppingItems.sortOrder), asc(shoppingItems.createdAt)),
    db
      .select()
      .from(tripExpenses)
      .where(
        and(eq(tripExpenses.tripId, tripId), eq(tripExpenses.isPersonal, false)),
      )
      .orderBy(desc(tripExpenses.expenseDate), desc(tripExpenses.createdAt)),
    db
      .select()
      .from(tripExpenses)
      .where(
        and(
          eq(tripExpenses.tripId, tripId),
          eq(tripExpenses.isPersonal, true),
          eq(tripExpenses.createdByUserId, userId),
        ),
      )
      .orderBy(desc(tripExpenses.expenseDate), desc(tripExpenses.createdAt)),
    db
      .select()
      .from(settlements)
      .where(eq(settlements.tripId, tripId))
      .orderBy(desc(settlements.settledAt), desc(settlements.createdAt)),
  ]);

  if (!trip) {
    throw new AppError("NOT_FOUND", "找不到旅程");
  }

  const combinedExpenses = [...groupExpenses, ...personalExpenses];
  const expenseIds = combinedExpenses.map((e) => e.id);

  const [payersRows, splitsRows] =
    expenseIds.length > 0
      ? await Promise.all([
          db
            .select()
            .from(expensePayers)
            .where(inArray(expensePayers.expenseId, expenseIds)),
          db
            .select()
            .from(tripExpenseSplits)
            .where(inArray(tripExpenseSplits.expenseId, expenseIds)),
        ])
      : [[], []];

  return buildTripJsonBackupPayload({
    ownerUserId: userId,
    trip,
    days,
    items,
    pins,
    tickets: [...sharedTickets, ...privateTickets],
    packing: [...sharedPacking, ...personalPacking],
    shopping: [...sharedShopping, ...personalShopping],
    expenses: combinedExpenses,
    expensePayers: payersRows,
    expenseSplits: splitsRows,
    settlements: tripSettlements,
  });
}
