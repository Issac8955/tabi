import { createId } from "@paralleldrive/cuid2";
import { sql } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";

// ---------------------------------------------------------------------------
// Enums
// ---------------------------------------------------------------------------

export const tripRoleEnum = pgEnum("trip_role", ["owner", "editor", "viewer"]);

export const itineraryStatusEnum = pgEnum("itinerary_status", [
  "scheduled",
  "wishlist",
]);

export const itineraryCategoryEnum = pgEnum("itinerary_category", [
  "flight",
  "lodging",
  "food",
  "attraction",
  "transit",
  "shopping",
  "other",
]);

export const EXPENSE_SPLIT_MODES = ["equal", "ratio", "exact"] as const;
export type ExpenseSplitMode = (typeof EXPENSE_SPLIT_MODES)[number];
export type LockedFxRates = Record<string, number>;
export interface ExpenseSplitPresetMemberWeight {
  userId: string;
  weight: number;
}

export const ticketTypeEnum = pgEnum("ticket_type", [
  "flight",
  "train",
  "lodging",
  "attraction",
  "insurance",
  "other",
]);

export const ticketVisibilityEnum = pgEnum("ticket_visibility", [
  "shared",
  "private",
]);

export type TripRole = (typeof tripRoleEnum.enumValues)[number];
export type ItineraryStatus = (typeof itineraryStatusEnum.enumValues)[number];
export const BOOKING_STATUS_VALUES = [
  "unbooked",
  "booked",
  "waitlist",
  "cancelled",
] as const;
export type BookingStatus = (typeof BOOKING_STATUS_VALUES)[number];
export type ItineraryCategory =
  (typeof itineraryCategoryEnum.enumValues)[number];
export type TicketType = (typeof ticketTypeEnum.enumValues)[number];
export type TicketVisibility = (typeof ticketVisibilityEnum.enumValues)[number];

export const TRANSIT_MODES = [
  "rail",
  "bus",
  "flight",
  "car",
  "charter",
  "ferry",
  "walk",
  "other",
] as const;
export type TransitMode = (typeof TRANSIT_MODES)[number];

export interface TransitMeta {
  mode: TransitMode;
  lineName: string | null;
  platformOrGate: string | null;
  durationMinutes: number | null;
  fareAmount: number | null;
  fareCurrency: string | null;
  contactNote: string | null;
}

export const TRIP_PIN_CATEGORIES = [
  "hotel",
  "station",
  "convenience",
  "meeting",
  "other",
] as const;
export type TripPinCategory = (typeof TRIP_PIN_CATEGORIES)[number];

export const BARCODE_FORMATS = ["qr", "code128", "aztec", "pdf417"] as const;
export type BarcodeFormat = (typeof BARCODE_FORMATS)[number];

export interface TicketStructuredMeta {
  terminal?: string | null;
  gate?: string | null;
  seatNumber?: string | null;
  baggageAllowance?: string | null;
  pnrNumber?: string | null;
  flightStatusUrl?: string | null;
  bookingReference?: string | null;
  selfCheckInCode?: string | null;
  checkInTime?: string | null;
  checkOutTime?: string | null;
  luggageRule?: string | null;
}

export interface EmergencyInfo {
  insurancePolicyNumber?: string | null;
  insurance24hHotline?: string | null;
  localMedicalPhone?: string | null;
  localPolicePhone?: string | null;
  consulatePhone?: string | null;
  dietaryRestrictionsNote?: string | null;
}

export interface QuickLinkItem {
  id: string;
  title: string;
  url: string;
  note?: string | null;
}

export const PACKING_SCOPES = ["personal", "shared"] as const;
export type PackingScope = (typeof PACKING_SCOPES)[number];

export const PACKING_CATEGORIES = [
  "clothing",
  "electronics",
  "documents",
  "medicine",
  "toiletries",
  "gear",
  "general",
] as const;
export type PackingCategory = (typeof PACKING_CATEGORIES)[number];

export const SHOPPING_SCOPES = ["personal", "shared"] as const;
export type ShoppingScope = (typeof SHOPPING_SCOPES)[number];

export const SHOPPING_STATUSES = ["planned", "purchased", "skipped"] as const;
export type ShoppingStatus = (typeof SHOPPING_STATUSES)[number];

export const SHARE_VIEW_MODES = ["standard", "companion"] as const;
export type ShareViewMode = (typeof SHARE_VIEW_MODES)[number];

export const ACTIVITY_ENTITY_TYPES = [
  "trip",
  "item",
  "ticket",
  "expense",
  "settlement",
  "packing",
  "shopping",
  "member",
  "share",
] as const;
export type ActivityEntityType = (typeof ACTIVITY_ENTITY_TYPES)[number];

export const VAULT_ITEM_CATEGORIES = [
  "loyalty",
  "insurance",
  "passport_reminder",
  "emergency_note",
] as const;
export type VaultItemCategory = (typeof VAULT_ITEM_CATEGORIES)[number];

export const ITINERARY_NOTE_VISIBILITIES = ["shared", "private"] as const;
export type ItineraryNoteVisibility =
  (typeof ITINERARY_NOTE_VISIBILITIES)[number];

export const TRIP_POLL_STATUSES = ["open", "closed", "resolved"] as const;
export type TripPollStatus = (typeof TRIP_POLL_STATUSES)[number];

export const TRANSIT_LEG_MODES = [
  "walk",
  "transit",
  "taxi",
  "drive",
  "shuttle",
] as const;
export type TransitLegMode = (typeof TRANSIT_LEG_MODES)[number];

export const NOTIFICATION_TYPES = [
  "itinerary_updated",
  "expense_added",
  "comment_mention",
  "task_assigned",
  "poll_created",
  "poll_promoted",
] as const;
export type NotificationType = (typeof NOTIFICATION_TYPES)[number];

export interface DaySnapshotItemData {
  originalItemId: string;
  title: string;
  category: ItineraryCategory;
  bookingStatus: BookingStatus;
  startTime: string | null;
  endTime: string | null;
  locationName: string | null;
  address: string | null;
  localName: string | null;
  localAddress: string | null;
  localPhone: string | null;
  mapUrl: string | null;
  lat: number | null;
  lng: number | null;
  transitMeta: TransitMeta | null;
  sortOrder: number;
  isTimeLocked: boolean;
  notes: string | null;
}

// ---------------------------------------------------------------------------
// Better Auth Tables
// ---------------------------------------------------------------------------

export const user = pgTable("user", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => createId()),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").default(false).notNull(),
  image: text("image"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at")
    .defaultNow()
    .$onUpdate(() => new Date())
    .notNull(),
});

export const session = pgTable(
  "session",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    expiresAt: timestamp("expires_at").notNull(),
    token: text("token").notNull().unique(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
  },
  (table) => [index("session_user_id_idx").on(table.userId)],
);

export const account = pgTable(
  "account",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at"),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index("account_user_id_idx").on(table.userId)],
);

export const verification = pgTable(
  "verification",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index("verification_identifier_idx").on(table.identifier)],
);

export const rateLimit = pgTable("rate_limit", {
  id: text("id")
    .primaryKey()
    .$defaultFn(() => createId()),
  key: text("key").notNull().unique(),
  count: integer("count").notNull(),
  lastRequest: bigint("last_request", { mode: "number" }).notNull(),
});

// ---------------------------------------------------------------------------
// Tabi Domain Tables
// ---------------------------------------------------------------------------

export const trips = pgTable(
  "trips",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    title: text("title").notNull(),
    destination: text("destination").notNull(),
    startDate: date("start_date", { mode: "string" }).notNull(),
    endDate: date("end_date", { mode: "string" }).notNull(),
    timezone: text("timezone").notNull(),
    baseCurrency: text("base_currency").default("HKD").notNull(),
    centerLat: doublePrecision("center_lat"),
    centerLng: doublePrecision("center_lng"),
    emergencyInfo: jsonb("emergency_info").$type<EmergencyInfo | null>(),
    quickLinks: jsonb("quick_links").$type<QuickLinkItem[] | null>(),
    lockedFxRates: jsonb("locked_fx_rates").$type<LockedFxRates | null>(),
    budgetLimitMinor: bigint("budget_limit_minor", { mode: "number" }),
    archivedAt: timestamp("archived_at", { withTimezone: true }),
    version: integer("version").default(1).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    check("trips_end_date_after_start_date", sql`${table.endDate} >= ${table.startDate}`),
    check(
      "trips_center_coords_pair",
      sql`(${table.centerLat} IS NULL) = (${table.centerLng} IS NULL)`,
    ),
    check(
      "trips_center_lat_range",
      sql`(${table.centerLat} IS NULL OR (${table.centerLat} >= -90 AND ${table.centerLat} <= 90))`,
    ),
    check(
      "trips_center_lng_range",
      sql`(${table.centerLng} IS NULL OR (${table.centerLng} >= -180 AND ${table.centerLng} <= 180))`,
    ),
    check(
      "trips_budget_limit_non_negative",
      sql`(${table.budgetLimitMinor} IS NULL OR ${table.budgetLimitMinor} >= 0)`,
    ),
    check("trips_version_positive_check", sql`${table.version} >= 1`),
  ],
);

export const tripMembers = pgTable(
  "trip_members",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    tripId: text("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: tripRoleEnum("role").notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("trip_members_trip_user_unique").on(table.tripId, table.userId),
    index("trip_members_user_idx").on(table.userId),
  ],
);

export const tripDays = pgTable(
  "trip_days",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    tripId: text("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    dayNumber: integer("day_number").notNull(),
    title: text("title"),
    notes: text("notes"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex("trip_days_trip_day_unique").on(table.tripId, table.dayNumber),
    check("trip_days_day_number_positive", sql`${table.dayNumber} >= 1`),
  ],
);

export const itineraryItems = pgTable(
  "itinerary_items",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    tripId: text("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    // Restrict deletion of trip_days so shrinking trip days must explicitly move items to wishlist first.
    tripDayId: text("trip_day_id").references(() => tripDays.id, {
      onDelete: "restrict",
    }),
    spanEndDayId: text("span_end_day_id").references(() => tripDays.id, {
      onDelete: "set null",
    }),
    status: itineraryStatusEnum("status").notNull(),
    bookingStatus: text("booking_status")
      .$type<BookingStatus>()
      .default("unbooked")
      .notNull(),
    isPlanB: boolean("is_plan_b").default(false).notNull(),
    isTimeLocked: boolean("is_time_locked").default(false).notNull(),
    arrivedAt: timestamp("arrived_at", { withTimezone: true }),
    category: itineraryCategoryEnum("category").default("other").notNull(),
    title: text("title").notNull(),
    startTime: text("start_time"),
    endTime: text("end_time"),
    locationName: text("location_name"),
    address: text("address"),
    localName: text("local_name"),
    localAddress: text("local_address"),
    localPhone: text("local_phone"),
    mapUrl: text("map_url"),
    lat: doublePrecision("lat"),
    lng: doublePrecision("lng"),
    transitMeta: jsonb("transit_meta").$type<TransitMeta | null>(),
    sortOrder: integer("sort_order").default(0).notNull(),
    notes: text("notes"),
    version: integer("version").default(1).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("itinerary_items_trip_idx").on(table.tripId),
    index("itinerary_items_day_idx").on(table.tripDayId),
    index("itinerary_items_day_planb_sort_idx").on(
      table.tripDayId,
      table.isPlanB,
      table.sortOrder,
    ),
    index("itinerary_items_span_end_day_idx")
      .on(table.spanEndDayId)
      .where(sql`${table.spanEndDayId} IS NOT NULL`),
    check(
      "itinerary_items_status_day_consistency",
      sql`((${table.status} = 'scheduled' AND ${table.tripDayId} IS NOT NULL) OR (${table.status} = 'wishlist' AND ${table.tripDayId} IS NULL))`,
    ),
    check(
      "itinerary_items_map_url_protocol",
      sql`(${table.mapUrl} IS NULL OR ${table.mapUrl} ~* '^https?://')`,
    ),
    check(
      "itinerary_items_booking_status_check",
      sql`${table.bookingStatus} IN ('unbooked', 'booked', 'waitlist', 'cancelled')`,
    ),
    check(
      "itinerary_items_span_end_day_check",
      sql`(${table.spanEndDayId} IS NULL OR (${table.tripDayId} IS NOT NULL AND ${table.spanEndDayId} <> ${table.tripDayId}))`,
    ),
    check(
      "itinerary_items_plan_b_consistency",
      sql`NOT (${table.isPlanB} = true AND (${table.tripDayId} IS NULL OR ${table.spanEndDayId} IS NOT NULL))`,
    ),
    check(
      "itinerary_items_version_positive_check",
      sql`${table.version} >= 1`,
    ),
  ],
);

export const tripInvitations = pgTable(
  "trip_invitations",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    tripId: text("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    invitedByUserId: text("invited_by_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    role: tripRoleEnum("role").notNull(),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at").notNull(),
    acceptedAt: timestamp("accepted_at"),
    acceptedByUserId: text("accepted_by_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    revokedAt: timestamp("revoked_at"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    index("trip_invitations_trip_idx").on(table.tripId),
    check(
      "trip_invitations_role_check",
      sql`${table.role} IN ('editor', 'viewer')`,
    ),
    check(
      "trip_invitations_expiry_check",
      sql`${table.expiresAt} > ${table.createdAt}`,
    ),
    check(
      "trip_invitations_accept_revoke_exclusive",
      sql`NOT (${table.acceptedAt} IS NOT NULL AND ${table.revokedAt} IS NOT NULL)`,
    ),
  ],
);

export const itineraryItemVotes = pgTable(
  "itinerary_item_votes",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    tripId: text("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    itemId: text("item_id")
      .notNull()
      .references(() => itineraryItems.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("itinerary_item_votes_item_user_unique").on(
      table.itemId,
      table.userId,
    ),
    index("itinerary_item_votes_trip_idx").on(table.tripId),
    index("itinerary_item_votes_item_idx").on(table.itemId),
  ],
);

export const tripExchangeRates = pgTable(
  "trip_exchange_rates",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    tripId: text("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    currency: text("currency").notNull(),
    rateToBaseMicros: bigint("rate_to_base_micros", {
      mode: "number",
    }).notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    uniqueIndex("trip_exchange_rates_trip_currency_unique").on(
      table.tripId,
      table.currency,
    ),
    check("trip_exchange_rates_positive", sql`${table.rateToBaseMicros} > 0`),
    check(
      "trip_exchange_rates_currency_format",
      sql`${table.currency} ~ '^[A-Z]{3}$'`,
    ),
  ],
);

export const cashKitties = pgTable(
  "cash_kitties",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    tripId: text("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    currency: text("currency").notNull(),
    custodianUserId: text("custodian_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("cash_kitties_trip_idx").on(table.tripId),
    check(
      "cash_kitties_currency_format",
      sql`${table.currency} ~ '^[A-Z]{3}$'`,
    ),
    check(
      "cash_kitties_name_length_check",
      sql`char_length(${table.name}) BETWEEN 1 AND 100`,
    ),
  ],
);

export const cashKittyContributions = pgTable(
  "cash_kitty_contributions",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    tripId: text("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    kittyId: text("kitty_id")
      .notNull()
      .references(() => cashKitties.id, { onDelete: "cascade" }),
    contributorUserId: text("contributor_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    note: text("note"),
    contributedAt: timestamp("contributed_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("cash_kitty_contributions_trip_idx").on(table.tripId),
    index("cash_kitty_contributions_kitty_idx").on(table.kittyId),
    check(
      "cash_kitty_contributions_amount_positive",
      sql`${table.amountMinor} > 0`,
    ),
  ],
);

export const tripExpenses = pgTable(
  "trip_expenses",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    tripId: text("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    itineraryItemId: text("itinerary_item_id").references(
      () => itineraryItems.id,
      { onDelete: "set null" },
    ),
    kittyId: text("kitty_id").references(() => cashKitties.id, {
      onDelete: "restrict",
    }),
    paidByUserId: text("paid_by_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdByUserId: text("created_by_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    category: itineraryCategoryEnum("category").default("other").notNull(),
    expenseDate: date("expense_date", { mode: "string" }).notNull(),
    currency: text("currency").notNull(),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    exchangeRateMicros: bigint("exchange_rate_micros", {
      mode: "number",
    }),
    exchangeRateOverride: doublePrecision("exchange_rate_override"),
    taxOrServiceMinor: integer("tax_or_service_minor").default(0).notNull(),
    baseAmountMinor: bigint("base_amount_minor", { mode: "number" }).notNull(),
    isPersonal: boolean("is_personal").default(false).notNull(),
    splitMode: text("split_mode")
      .$type<ExpenseSplitMode>()
      .default("equal")
      .notNull(),
    notes: text("notes"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("trip_expenses_trip_date_idx").on(table.tripId, table.expenseDate),
    index("trip_expenses_itinerary_item_idx").on(table.itineraryItemId),
    index("trip_expenses_kitty_idx").on(table.kittyId),
    index("trip_expenses_trip_personal_creator_idx").on(
      table.tripId,
      table.isPersonal,
      table.createdByUserId,
    ),
    check("trip_expenses_amount_positive", sql`${table.amountMinor} > 0`),
    check(
      "trip_expenses_kitty_not_personal",
      sql`NOT (${table.kittyId} IS NOT NULL AND ${table.isPersonal} = true)`,
    ),
    check(
      "trip_expenses_rate_positive",
      sql`(${table.exchangeRateMicros} IS NULL OR ${table.exchangeRateMicros} > 0)`,
    ),
    check(
      "trip_expenses_exchange_rate_override_positive",
      sql`(${table.exchangeRateOverride} IS NULL OR ${table.exchangeRateOverride} > 0)`,
    ),
    check(
      "trip_expenses_tax_or_service_non_negative",
      sql`${table.taxOrServiceMinor} >= 0`,
    ),
    check(
      "trip_expenses_split_mode_check",
      sql`${table.splitMode} IN ('equal', 'ratio', 'exact')`,
    ),
    check(
      "trip_expenses_base_amount_non_negative",
      sql`${table.baseAmountMinor} >= 0`,
    ),
    check(
      "trip_expenses_currency_format",
      sql`${table.currency} ~ '^[A-Z]{3}$'`,
    ),
  ],
);

export const expensePayers = pgTable(
  "expense_payers",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    expenseId: text("expense_id")
      .notNull()
      .references(() => tripExpenses.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
  },
  (table) => [
    uniqueIndex("expense_payers_expense_user_unique").on(
      table.expenseId,
      table.userId,
    ),
    index("expense_payers_expense_idx").on(table.expenseId),
    check("expense_payers_amount_positive", sql`${table.amountMinor} > 0`),
  ],
);

export const tripExpenseSplits = pgTable(
  "trip_expense_splits",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    tripId: text("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    expenseId: text("expense_id")
      .notNull()
      .references(() => tripExpenses.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    shareMinor: bigint("share_minor", { mode: "number" }).notNull(),
    baseShareMinor: bigint("base_share_minor", { mode: "number" }).notNull(),
    splitWeight: doublePrecision("split_weight"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("trip_expense_splits_expense_user_unique").on(
      table.expenseId,
      table.userId,
    ),
    index("trip_expense_splits_trip_idx").on(table.tripId),
    index("trip_expense_splits_expense_idx").on(table.expenseId),
    check("trip_expense_splits_share_non_negative", sql`${table.shareMinor} >= 0`),
    check(
      "trip_expense_splits_base_share_non_negative",
      sql`${table.baseShareMinor} >= 0`,
    ),
    check(
      "trip_expense_splits_weight_positive",
      sql`(${table.splitWeight} IS NULL OR ${table.splitWeight} > 0)`,
    ),
  ],
);

export const settlements = pgTable(
  "settlements",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    tripId: text("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    fromUserId: text("from_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    toUserId: text("to_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    amountMinor: bigint("amount_minor", { mode: "number" }).notNull(),
    currency: text("currency").notNull(),
    settledAt: timestamp("settled_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    note: text("note"),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("settlements_trip_currency_idx").on(table.tripId, table.currency),
    check(
      "settlements_distinct_users",
      sql`${table.fromUserId} <> ${table.toUserId}`,
    ),
    check("settlements_amount_positive", sql`${table.amountMinor} > 0`),
    check(
      "settlements_currency_format",
      sql`${table.currency} ~ '^[A-Z]{3}$'`,
    ),
  ],
);

export const tripTickets = pgTable(
  "trip_tickets",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    tripId: text("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    itineraryItemId: text("itinerary_item_id").references(
      () => itineraryItems.id,
      { onDelete: "set null" },
    ),
    createdByUserId: text("created_by_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    ticketType: ticketTypeEnum("ticket_type").default("other").notNull(),
    visibility: ticketVisibilityEnum("visibility").default("shared").notNull(),
    title: text("title").notNull(),
    provider: text("provider"),
    bookingReference: text("booking_reference"),
    holderName: text("holder_name"),
    eventDate: date("event_date", { mode: "string" }),
    eventTime: text("event_time"),
    seatOrRefDetail: text("seat_or_ref_detail"),
    voucherUrl: text("voucher_url"),
    qrPayload: text("qr_payload"),
    barcodeFormat: text("barcode_format")
      .$type<BarcodeFormat>()
      .default("qr")
      .notNull(),
    structuredMeta: jsonb("structured_meta").$type<TicketStructuredMeta | null>(),
    notes: text("notes"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("trip_tickets_trip_date_idx").on(table.tripId, table.eventDate),
    index("trip_tickets_itinerary_item_idx").on(table.itineraryItemId),
    index("trip_tickets_creator_idx").on(table.createdByUserId),
    check(
      "trip_tickets_voucher_url_protocol",
      sql`(${table.voucherUrl} IS NULL OR ${table.voucherUrl} ~* '^https?://')`,
    ),
    check(
      "trip_tickets_event_time_format",
      sql`(${table.eventTime} IS NULL OR ${table.eventTime} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')`,
    ),
    check(
      "trip_tickets_barcode_format_check",
      sql`${table.barcodeFormat} IN ('qr', 'code128', 'aztec', 'pdf417')`,
    ),
  ],
);

export const tripPublicShares = pgTable(
  "trip_public_shares",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    tripId: text("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    createdByUserId: text("created_by_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    passwordHash: text("password_hash"),
    expiresAt: timestamp("expires_at", { withTimezone: true }),
    defaultViewMode: text("default_view_mode")
      .$type<ShareViewMode>()
      .default("standard")
      .notNull(),
    showSharedTickets: boolean("show_shared_tickets").default(false).notNull(),
    revokedAt: timestamp("revoked_at"),
    cloneCount: integer("clone_count").default(0).notNull(),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("trip_public_shares_trip_idx").on(table.tripId),
    uniqueIndex("trip_public_shares_active_trip_unique")
      .on(table.tripId)
      .where(sql`${table.revokedAt} IS NULL`),
    check(
      "trip_public_shares_clone_count_non_negative",
      sql`${table.cloneCount} >= 0`,
    ),
    check(
      "trip_public_shares_default_view_mode_check",
      sql`${table.defaultViewMode} IN ('standard', 'companion')`,
    ),
  ],
);

export const tripPins = pgTable(
  "trip_pins",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    tripId: text("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    label: text("label").notNull(),
    category: text("category")
      .$type<TripPinCategory>()
      .default("other")
      .notNull(),
    lat: doublePrecision("lat").notNull(),
    lng: doublePrecision("lng").notNull(),
    note: text("note"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("trip_pins_trip_idx").on(table.tripId),
    check(
      "trip_pins_category_check",
      sql`${table.category} IN ('hotel', 'station', 'convenience', 'meeting', 'other')`,
    ),
    check(
      "trip_pins_lat_range",
      sql`${table.lat} >= -90 AND ${table.lat} <= 90`,
    ),
    check(
      "trip_pins_lng_range",
      sql`${table.lng} >= -180 AND ${table.lng} <= 180`,
    ),
  ],
);

export const packingItems = pgTable(
  "packing_items",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    tripId: text("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    scope: text("scope")
      .$type<PackingScope>()
      .default("shared")
      .notNull(),
    ownerUserId: text("owner_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    assigneeUserId: text("assignee_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    category: text("category")
      .$type<PackingCategory>()
      .default("general")
      .notNull(),
    title: text("title").notNull(),
    quantity: integer("quantity").default(1).notNull(),
    isChecked: boolean("is_checked").default(false).notNull(),
    isTodo: boolean("is_todo").default(false).notNull(),
    dueDate: date("due_date", { mode: "string" }),
    sortOrder: integer("sort_order").default(0).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("packing_items_trip_scope_owner_idx").on(
      table.tripId,
      table.scope,
      table.ownerUserId,
    ),
    index("packing_items_trip_todo_idx").on(table.tripId, table.isTodo),
    index("packing_items_assignee_idx").on(table.assigneeUserId),
    check(
      "packing_items_scope_check",
      sql`${table.scope} IN ('personal', 'shared')`,
    ),
    check(
      "packing_items_category_check",
      sql`${table.category} IN ('clothing', 'electronics', 'documents', 'medicine', 'toiletries', 'gear', 'general')`,
    ),
    check("packing_items_quantity_check", sql`${table.quantity} >= 1`),
  ],
);

export const shoppingItems = pgTable(
  "shopping_items",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    tripId: text("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    ownerUserId: text("owner_user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    scope: text("scope")
      .$type<ShoppingScope>()
      .default("personal")
      .notNull(),
    title: text("title").notNull(),
    targetStore: text("target_store"),
    recipientName: text("recipient_name"),
    currency: text("currency").notNull(),
    budgetMinor: bigint("budget_minor", { mode: "number" }),
    actualMinor: bigint("actual_minor", { mode: "number" }),
    quantity: integer("quantity").default(1).notNull(),
    taxFreeEligible: boolean("tax_free_eligible").default(false).notNull(),
    status: text("status")
      .$type<ShoppingStatus>()
      .default("planned")
      .notNull(),
    note: text("note"),
    linkedExpenseId: text("linked_expense_id")
      .unique()
      .references(() => tripExpenses.id, { onDelete: "set null" }),
    sortOrder: integer("sort_order").default(0).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("shopping_items_trip_scope_owner_idx").on(
      table.tripId,
      table.scope,
      table.ownerUserId,
    ),
    index("shopping_items_trip_status_idx").on(table.tripId, table.status),
    check(
      "shopping_items_scope_check",
      sql`${table.scope} IN ('personal', 'shared')`,
    ),
    check(
      "shopping_items_status_check",
      sql`${table.status} IN ('planned', 'purchased', 'skipped')`,
    ),
    check(
      "shopping_items_currency_format",
      sql`${table.currency} ~ '^[A-Z]{3}$'`,
    ),
    check(
      "shopping_items_budget_non_negative",
      sql`(${table.budgetMinor} IS NULL OR ${table.budgetMinor} >= 0)`,
    ),
    check(
      "shopping_items_actual_non_negative",
      sql`(${table.actualMinor} IS NULL OR ${table.actualMinor} >= 0)`,
    ),
    check("shopping_items_quantity_check", sql`${table.quantity} >= 1`),
  ],
);

export const tripActivityLogs = pgTable(
  "trip_activity_logs",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    tripId: text("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    actorUserId: text("actor_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    actionType: text("action_type").notNull(),
    entityType: text("entity_type").$type<ActivityEntityType>().notNull(),
    entitySummary: text("entity_summary").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("trip_activity_logs_trip_created_idx").on(
      table.tripId,
      table.createdAt.desc(),
    ),
    check(
      "trip_activity_logs_entity_type_check",
      sql`${table.entityType} IN ('trip', 'item', 'ticket', 'expense', 'settlement', 'packing', 'shopping', 'member', 'share')`,
    ),
  ],
);

export const rateLimitEntries = pgTable(
  "rate_limit_entries",
  {
    key: text("key").primaryKey(),
    count: integer("count").default(1).notNull(),
    windowResetAt: timestamp("window_reset_at", { withTimezone: true }).notNull(),
  },
  (table) => [
    index("rate_limit_entries_window_reset_idx").on(table.windowResetAt),
  ],
);

export const userVaultItems = pgTable(
  "user_vault_items",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    category: text("category").$type<VaultItemCategory>().notNull(),
    label: text("label").notNull(),
    encryptedValue: text("encrypted_value").notNull(),
    expiresOn: date("expires_on", { mode: "string" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("user_vault_items_user_idx").on(table.userId),
    check(
      "user_vault_items_category_check",
      sql`${table.category} IN ('loyalty', 'insurance', 'passport_reminder', 'emergency_note')`,
    ),
    check(
      "user_vault_items_label_length_check",
      sql`char_length(${table.label}) <= 100`,
    ),
  ],
);

export const packingTemplates = pgTable(
  "packing_templates",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    description: text("description"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [index("packing_templates_user_idx").on(table.userId)],
);

export const packingTemplateItems = pgTable(
  "packing_template_items",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    templateId: text("template_id")
      .notNull()
      .references(() => packingTemplates.id, { onDelete: "cascade" }),
    category: text("category")
      .$type<PackingCategory>()
      .default("general")
      .notNull(),
    name: text("name").notNull(),
    quantity: integer("quantity").default(1).notNull(),
    sortOrder: integer("sort_order").default(0).notNull(),
  },
  (table) => [
    index("packing_template_items_template_idx").on(table.templateId),
    check(
      "packing_template_items_category_check",
      sql`${table.category} IN ('clothing', 'electronics', 'documents', 'medicine', 'toiletries', 'gear', 'general')`,
    ),
    check("packing_template_items_quantity_check", sql`${table.quantity} >= 1`),
  ],
);

export const itineraryNotes = pgTable(
  "itinerary_notes",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    tripId: text("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    itineraryItemId: text("itinerary_item_id")
      .notNull()
      .references(() => itineraryItems.id, { onDelete: "cascade" }),
    authorId: text("author_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    visibility: text("visibility")
      .$type<ItineraryNoteVisibility>()
      .default("shared")
      .notNull(),
    content: text("content").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("itinerary_notes_trip_idx").on(table.tripId),
    index("itinerary_notes_item_idx").on(table.itineraryItemId),
    index("itinerary_notes_author_idx").on(table.authorId),
    check(
      "itinerary_notes_visibility_check",
      sql`${table.visibility} IN ('shared', 'private')`,
    ),
    check(
      "itinerary_notes_content_length_check",
      sql`char_length(${table.content}) BETWEEN 1 AND 500`,
    ),
  ],
);

export const userFxBatches = pgTable(
  "user_fx_batches",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    tripId: text("trip_id").references(() => trips.id, {
      onDelete: "set null",
    }),
    baseCurrency: text("base_currency").notNull(),
    targetCurrency: text("target_currency").notNull(),
    baseAmountMinor: bigint("base_amount_minor", { mode: "number" }).notNull(),
    targetAmountMinor: bigint("target_amount_minor", {
      mode: "number",
    }).notNull(),
    exchangedOn: date("exchanged_on", { mode: "string" }).notNull(),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("user_fx_batches_user_idx").on(table.userId),
    index("user_fx_batches_trip_idx").on(table.tripId),
    check(
      "user_fx_batches_base_amount_positive",
      sql`${table.baseAmountMinor} > 0`,
    ),
    check(
      "user_fx_batches_target_amount_positive",
      sql`${table.targetAmountMinor} > 0`,
    ),
    check(
      "user_fx_batches_base_currency_format",
      sql`${table.baseCurrency} ~ '^[A-Z]{3}$'`,
    ),
    check(
      "user_fx_batches_target_currency_format",
      sql`${table.targetCurrency} ~ '^[A-Z]{3}$'`,
    ),
    check(
      "user_fx_batches_currencies_distinct",
      sql`${table.baseCurrency} <> ${table.targetCurrency}`,
    ),
  ],
);

export const expenseSplitPresets = pgTable(
  "expense_split_presets",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    tripId: text("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    splitMode: text("split_mode")
      .$type<ExpenseSplitMode>()
      .default("equal")
      .notNull(),
    memberWeights: jsonb("member_weights")
      .$type<ExpenseSplitPresetMemberWeight[]>()
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("expense_split_presets_trip_idx").on(table.tripId),
    check(
      "expense_split_presets_split_mode_check",
      sql`${table.splitMode} IN ('equal', 'ratio', 'exact')`,
    ),
    check(
      "expense_split_presets_name_length_check",
      sql`char_length(${table.name}) BETWEEN 1 AND 80`,
    ),
  ],
);

// ---------------------------------------------------------------------------
// M3 PR #4: Comments, Wishlist Polls, and Single-Day Snapshots
// ---------------------------------------------------------------------------

export const itineraryComments = pgTable(
  "itinerary_comments",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    tripId: text("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    itineraryItemId: text("itinerary_item_id")
      .notNull()
      .references(() => itineraryItems.id, { onDelete: "cascade" }),
    authorId: text("author_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    content: text("content").notNull(),
    mentionedUserIds: jsonb("mentioned_user_ids")
      .$type<string[]>()
      .default(sql`'[]'::jsonb`)
      .notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("itinerary_comments_trip_idx").on(table.tripId),
    index("itinerary_comments_item_created_idx").on(
      table.itineraryItemId,
      table.createdAt,
    ),
    index("itinerary_comments_author_idx").on(table.authorId),
    check(
      "itinerary_comments_content_length_check",
      sql`char_length(${table.content}) BETWEEN 1 AND 1000`,
    ),
  ],
);

export const tripPolls = pgTable(
  "trip_polls",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    tripId: text("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    question: text("question").notNull(),
    allowMultiple: boolean("allow_multiple").default(false).notNull(),
    status: text("status")
      .$type<TripPollStatus>()
      .default("open")
      .notNull(),
    closesAt: timestamp("closes_at", { withTimezone: true }),
    promotedOptionId: text("promoted_option_id"),
    promotedItemId: text("promoted_item_id").references(
      () => itineraryItems.id,
      { onDelete: "set null" },
    ),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("trip_polls_trip_created_idx").on(table.tripId, table.createdAt),
    check(
      "trip_polls_status_check",
      sql`${table.status} IN ('open', 'closed', 'resolved')`,
    ),
    check(
      "trip_polls_question_length_check",
      sql`char_length(${table.question}) BETWEEN 1 AND 200`,
    ),
  ],
);

export const tripPollOptions = pgTable(
  "trip_poll_options",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    pollId: text("poll_id")
      .notNull()
      .references(() => tripPolls.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    note: text("note"),
    wishlistItemId: text("wishlist_item_id").references(
      () => itineraryItems.id,
      { onDelete: "set null" },
    ),
    sortOrder: integer("sort_order").default(0).notNull(),
  },
  (table) => [
    index("trip_poll_options_poll_idx").on(table.pollId, table.sortOrder),
    check(
      "trip_poll_options_title_length_check",
      sql`char_length(${table.title}) BETWEEN 1 AND 120`,
    ),
  ],
);

export const tripPollVotes = pgTable(
  "trip_poll_votes",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    pollId: text("poll_id")
      .notNull()
      .references(() => tripPolls.id, { onDelete: "cascade" }),
    optionId: text("option_id")
      .notNull()
      .references(() => tripPollOptions.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("trip_poll_votes_poll_idx").on(table.pollId),
    index("trip_poll_votes_option_idx").on(table.optionId),
    uniqueIndex("trip_poll_votes_unique").on(
      table.pollId,
      table.optionId,
      table.userId,
    ),
  ],
);

export const tripDaySnapshots = pgTable(
  "trip_day_snapshots",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    tripId: text("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    dayKey: text("day_key").notNull(),
    label: text("label"),
    snapshotData: jsonb("snapshot_data")
      .$type<DaySnapshotItemData[]>()
      .notNull(),
    createdBy: text("created_by")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("trip_day_snapshots_trip_day_created_idx").on(
      table.tripId,
      table.dayKey,
      table.createdAt,
    ),
    check(
      "trip_day_snapshots_label_length_check",
      sql`(${table.label} IS NULL OR char_length(${table.label}) <= 120)`,
    ),
  ],
);

// ---------------------------------------------------------------------------
// M3 PR #4.5: Point-to-Point Transit Connections & Transfer Assistant
// ---------------------------------------------------------------------------

export const tripTransitLegs = pgTable(
  "trip_transit_legs",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    tripId: text("trip_id")
      .notNull()
      .references(() => trips.id, { onDelete: "cascade" }),
    fromItemId: text("from_item_id")
      .notNull()
      .references(() => itineraryItems.id, { onDelete: "cascade" }),
    toItemId: text("to_item_id")
      .notNull()
      .references(() => itineraryItems.id, { onDelete: "cascade" }),
    mode: text("mode")
      .$type<TransitLegMode>()
      .default("transit")
      .notNull(),
    lineName: text("line_name"),
    platform: text("platform"),
    departureStation: text("departure_station"),
    departureStationLocal: text("departure_station_local"),
    arrivalStation: text("arrival_station"),
    arrivalStationLocal: text("arrival_station_local"),
    plannedDepartureTime: text("planned_departure_time"),
    plannedArrivalTime: text("planned_arrival_time"),
    backupDepartureTime: text("backup_departure_time"),
    backupArrivalTime: text("backup_arrival_time"),
    estimatedMinutes: integer("estimated_minutes"),
    fareNote: text("fare_note"),
    note: text("note"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("trip_transit_legs_trip_idx").on(table.tripId),
    index("trip_transit_legs_from_item_idx").on(table.fromItemId),
    index("trip_transit_legs_to_item_idx").on(table.toItemId),
    uniqueIndex("trip_transit_legs_trip_from_to_unique").on(
      table.tripId,
      table.fromItemId,
      table.toItemId,
    ),
    check(
      "trip_transit_legs_distinct_items",
      sql`${table.fromItemId} <> ${table.toItemId}`,
    ),
    check(
      "trip_transit_legs_mode_check",
      sql`${table.mode} IN ('walk', 'transit', 'taxi', 'drive', 'shuttle')`,
    ),
    check(
      "trip_transit_legs_estimated_minutes_check",
      sql`(${table.estimatedMinutes} IS NULL OR (${table.estimatedMinutes} > 0 AND ${table.estimatedMinutes} <= 1440))`,
    ),
    check(
      "trip_transit_legs_planned_dep_format",
      sql`(${table.plannedDepartureTime} IS NULL OR ${table.plannedDepartureTime} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')`,
    ),
    check(
      "trip_transit_legs_planned_arr_format",
      sql`(${table.plannedArrivalTime} IS NULL OR ${table.plannedArrivalTime} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')`,
    ),
    check(
      "trip_transit_legs_backup_dep_format",
      sql`(${table.backupDepartureTime} IS NULL OR ${table.backupDepartureTime} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')`,
    ),
    check(
      "trip_transit_legs_backup_arr_format",
      sql`(${table.backupArrivalTime} IS NULL OR ${table.backupArrivalTime} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$')`,
    ),
    check(
      "trip_transit_legs_line_name_length_check",
      sql`(${table.lineName} IS NULL OR char_length(${table.lineName}) <= 120)`,
    ),
    check(
      "trip_transit_legs_platform_length_check",
      sql`(${table.platform} IS NULL OR char_length(${table.platform}) <= 60)`,
    ),
    check(
      "trip_transit_legs_dep_station_length_check",
      sql`(${table.departureStation} IS NULL OR char_length(${table.departureStation}) <= 120)`,
    ),
    check(
      "trip_transit_legs_dep_station_local_length_check",
      sql`(${table.departureStationLocal} IS NULL OR char_length(${table.departureStationLocal}) <= 120)`,
    ),
    check(
      "trip_transit_legs_arr_station_length_check",
      sql`(${table.arrivalStation} IS NULL OR char_length(${table.arrivalStation}) <= 120)`,
    ),
    check(
      "trip_transit_legs_arr_station_local_length_check",
      sql`(${table.arrivalStationLocal} IS NULL OR char_length(${table.arrivalStationLocal}) <= 120)`,
    ),
    check(
      "trip_transit_legs_fare_note_length_check",
      sql`(${table.fareNote} IS NULL OR char_length(${table.fareNote}) <= 100)`,
    ),
    check(
      "trip_transit_legs_note_length_check",
      sql`(${table.note} IS NULL OR char_length(${table.note}) <= 300)`,
    ),
  ],
);

// ---------------------------------------------------------------------------
// M3 PR #5: In-App Notification Center & Native Web Push (VAPID)
// ---------------------------------------------------------------------------

export const notifications = pgTable(
  "notifications",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    tripId: text("trip_id").references(() => trips.id, {
      onDelete: "cascade",
    }),
    actorUserId: text("actor_user_id").references(() => user.id, {
      onDelete: "set null",
    }),
    type: text("type").$type<NotificationType>().notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    targetPath: text("target_path").notNull(),
    readAt: timestamp("read_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("notifications_user_idx").on(table.userId),
    index("notifications_trip_idx").on(table.tripId),
    index("notifications_user_created_idx").on(
      table.userId,
      table.createdAt.desc(),
    ),
    check(
      "notifications_type_check",
      sql`${table.type} IN ('itinerary_updated', 'expense_added', 'comment_mention', 'task_assigned', 'poll_created', 'poll_promoted')`,
    ),
    check(
      "notifications_title_length_check",
      sql`char_length(${table.title}) BETWEEN 1 AND 120`,
    ),
    check(
      "notifications_body_length_check",
      sql`char_length(${table.body}) BETWEEN 1 AND 240`,
    ),
    check(
      "notifications_target_path_check",
      sql`${table.targetPath} LIKE '/%'`,
    ),
  ],
);

export const pushSubscriptions = pgTable(
  "push_subscriptions",
  {
    id: text("id")
      .primaryKey()
      .$defaultFn(() => createId()),
    userId: text("user_id")
      .notNull()
      .references(() => user.id, { onDelete: "cascade" }),
    endpoint: text("endpoint").notNull(),
    p256dh: text("p256dh").notNull(),
    auth: text("auth").notNull(),
    userAgent: text("user_agent"),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("push_subscriptions_user_idx").on(table.userId),
    uniqueIndex("push_subscriptions_endpoint_unique").on(table.endpoint),
    check(
      "push_subscriptions_endpoint_https_check",
      sql`${table.endpoint} ~* '^https://'`,
    ),
    check(
      "push_subscriptions_p256dh_non_empty",
      sql`char_length(${table.p256dh}) >= 1`,
    ),
    check(
      "push_subscriptions_auth_non_empty",
      sql`char_length(${table.auth}) >= 1`,
    ),
  ],
);

export const userNotificationPreferences = pgTable(
  "user_notification_preferences",
  {
    userId: text("user_id")
      .primaryKey()
      .references(() => user.id, { onDelete: "cascade" }),
    pushEnabled: boolean("push_enabled").default(true).notNull(),
    notifyItinerary: boolean("notify_itinerary").default(true).notNull(),
    notifyExpenses: boolean("notify_expenses").default(true).notNull(),
    notifyMentions: boolean("notify_mentions").default(true).notNull(),
    notifyTasks: boolean("notify_tasks").default(true).notNull(),
    notifyPolls: boolean("notify_polls").default(true).notNull(),
    quietHoursEnabled: boolean("quiet_hours_enabled").default(true).notNull(),
    quietStart: text("quiet_start").default("23:00").notNull(),
    quietEnd: text("quiet_end").default("07:00").notNull(),
    timezone: text("timezone").default("UTC").notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    check(
      "user_notification_preferences_quiet_start_format",
      sql`${table.quietStart} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'`,
    ),
    check(
      "user_notification_preferences_quiet_end_format",
      sql`${table.quietEnd} ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'`,
    ),
    check(
      "user_notification_preferences_timezone_length",
      sql`char_length(${table.timezone}) BETWEEN 1 AND 100`,
    ),
  ],
);
