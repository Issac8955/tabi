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

export type TripRole = (typeof tripRoleEnum.enumValues)[number];
export type ItineraryStatus = (typeof itineraryStatusEnum.enumValues)[number];
export type ItineraryCategory =
  (typeof itineraryCategoryEnum.enumValues)[number];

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
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    check("trips_end_date_after_start_date", sql`${table.endDate} >= ${table.startDate}`),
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
    status: itineraryStatusEnum("status").notNull(),
    category: itineraryCategoryEnum("category").default("other").notNull(),
    title: text("title").notNull(),
    startTime: text("start_time"),
    endTime: text("end_time"),
    locationName: text("location_name"),
    address: text("address"),
    localAddress: text("local_address"),
    mapUrl: text("map_url"),
    lat: doublePrecision("lat"),
    lng: doublePrecision("lng"),
    sortOrder: integer("sort_order").default(0).notNull(),
    notes: text("notes"),
    createdAt: timestamp("created_at").defaultNow().notNull(),
    updatedAt: timestamp("updated_at")
      .defaultNow()
      .$onUpdate(() => new Date())
      .notNull(),
  },
  (table) => [
    index("itinerary_items_trip_idx").on(table.tripId),
    index("itinerary_items_day_idx").on(table.tripDayId),
    check(
      "itinerary_items_status_day_consistency",
      sql`((${table.status} = 'scheduled' AND ${table.tripDayId} IS NOT NULL) OR (${table.status} = 'wishlist' AND ${table.tripDayId} IS NULL))`,
    ),
    check(
      "itinerary_items_map_url_protocol",
      sql`(${table.mapUrl} IS NULL OR ${table.mapUrl} ~* '^https?://')`,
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
