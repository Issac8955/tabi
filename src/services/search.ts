import { and, asc, desc, eq, ilike, or, sql } from "drizzle-orm";
import { getDb } from "@/db";
import {
  itineraryItems,
  packingItems,
  shoppingItems,
  tripDays,
  tripExpenses,
  tripPins,
  trips,
  tripTickets,
} from "@/db/schema";
import { formatMinorAmount } from "@/lib/money";
import { tripSearchQuerySchema } from "@/lib/validations/search";
import {
  sanitizeEmergencyInfo,
  sanitizeQuickLinks,
} from "@/lib/validations/trip";
import { AppError } from "./errors";
import { requireTripRole } from "./permissions";

export type TripSearchEntityType =
  | "itinerary"
  | "ticket"
  | "packing"
  | "shopping"
  | "expense"
  | "pin"
  | "emergency";

export type TripSearchTab =
  | "itinerary"
  | "tickets"
  | "packing"
  | "shopping"
  | "expenses"
  | "emergency";

export interface TripSearchResultItem {
  id: string;
  entityType: TripSearchEntityType;
  categoryLabel: string;
  title: string;
  subtitle: string;
  isPrivate: boolean;
  target: {
    tab: TripSearchTab;
    href: string;
    dayId?: string | null;
    dayNumber?: number | null;
    itemId?: string;
  };
}

function escapeIlikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, (ch) => `\\${ch}`);
}

export async function searchTripContent(
  userId: string,
  tripId: string,
  rawQuery: string,
): Promise<{ query: string; results: TripSearchResultItem[] }> {
  await requireTripRole(userId, tripId, ["owner", "editor", "viewer"], {
    allowArchived: true,
  });

  const parsed = tripSearchQuerySchema.safeParse({ q: rawQuery });
  if (!parsed.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsed.error.issues[0]?.message ?? "搜尋關鍵字無效",
    );
  }

  const query = parsed.data.q;
  const pattern = `%${escapeIlikePattern(query)}%`;
  const lowerQuery = query.toLowerCase();
  const db = getDb();

  const [
    [tripRow],
    dayRows,
    itineraryRows,
    ticketRows,
    packingRows,
    shoppingRows,
    expenseRows,
    pinRows,
  ] = await Promise.all([
    db
      .select({
        id: trips.id,
        emergencyInfo: trips.emergencyInfo,
        quickLinks: trips.quickLinks,
      })
      .from(trips)
      .where(eq(trips.id, tripId))
      .limit(1),
    db
      .select({
        id: tripDays.id,
        dayNumber: tripDays.dayNumber,
      })
      .from(tripDays)
      .where(eq(tripDays.tripId, tripId)),
    db
      .select({
        id: itineraryItems.id,
        tripDayId: itineraryItems.tripDayId,
        status: itineraryItems.status,
        title: itineraryItems.title,
        startTime: itineraryItems.startTime,
        localName: itineraryItems.localName,
        localAddress: itineraryItems.localAddress,
        locationName: itineraryItems.locationName,
        notes: itineraryItems.notes,
      })
      .from(itineraryItems)
      .where(
        and(
          eq(itineraryItems.tripId, tripId),
          or(
            ilike(itineraryItems.title, pattern),
            ilike(itineraryItems.notes, pattern),
            ilike(itineraryItems.locationName, pattern),
            ilike(itineraryItems.address, pattern),
            ilike(itineraryItems.localName, pattern),
            ilike(itineraryItems.localAddress, pattern),
            sql`COALESCE(${itineraryItems.transitMeta}::text, '') ILIKE ${pattern}`,
          ),
        ),
      )
      .orderBy(asc(itineraryItems.sortOrder), asc(itineraryItems.createdAt))
      .limit(12),
    db
      .select({
        id: tripTickets.id,
        visibility: tripTickets.visibility,
        title: tripTickets.title,
        provider: tripTickets.provider,
        bookingReference: tripTickets.bookingReference,
        eventDate: tripTickets.eventDate,
      })
      .from(tripTickets)
      .where(
        and(
          eq(tripTickets.tripId, tripId),
          or(
            eq(tripTickets.visibility, "shared"),
            eq(tripTickets.createdByUserId, userId),
          ),
          or(
            ilike(tripTickets.title, pattern),
            ilike(tripTickets.provider, pattern),
            ilike(tripTickets.bookingReference, pattern),
            ilike(tripTickets.seatOrRefDetail, pattern),
            ilike(tripTickets.notes, pattern),
            sql`COALESCE(${tripTickets.structuredMeta}::text, '') ILIKE ${pattern}`,
          ),
        ),
      )
      .orderBy(desc(tripTickets.createdAt))
      .limit(10),
    db
      .select({
        id: packingItems.id,
        scope: packingItems.scope,
        title: packingItems.title,
        category: packingItems.category,
      })
      .from(packingItems)
      .where(
        and(
          eq(packingItems.tripId, tripId),
          or(
            eq(packingItems.scope, "shared"),
            eq(packingItems.ownerUserId, userId),
          ),
          or(
            ilike(packingItems.title, pattern),
            ilike(packingItems.category, pattern),
          ),
        ),
      )
      .orderBy(asc(packingItems.sortOrder))
      .limit(8),
    db
      .select({
        id: shoppingItems.id,
        scope: shoppingItems.scope,
        title: shoppingItems.title,
        targetStore: shoppingItems.targetStore,
        recipientName: shoppingItems.recipientName,
      })
      .from(shoppingItems)
      .where(
        and(
          eq(shoppingItems.tripId, tripId),
          or(
            eq(shoppingItems.scope, "shared"),
            eq(shoppingItems.ownerUserId, userId),
          ),
          or(
            ilike(shoppingItems.title, pattern),
            ilike(shoppingItems.targetStore, pattern),
            ilike(shoppingItems.recipientName, pattern),
            ilike(shoppingItems.note, pattern),
          ),
        ),
      )
      .orderBy(asc(shoppingItems.sortOrder))
      .limit(8),
    db
      .select({
        id: tripExpenses.id,
        isPersonal: tripExpenses.isPersonal,
        title: tripExpenses.title,
        currency: tripExpenses.currency,
        amountMinor: tripExpenses.amountMinor,
        taxOrServiceMinor: tripExpenses.taxOrServiceMinor,
        expenseDate: tripExpenses.expenseDate,
      })
      .from(tripExpenses)
      .where(
        and(
          eq(tripExpenses.tripId, tripId),
          or(
            eq(tripExpenses.isPersonal, false),
            eq(tripExpenses.createdByUserId, userId),
          ),
          or(
            ilike(tripExpenses.title, pattern),
            ilike(tripExpenses.notes, pattern),
          ),
        ),
      )
      .orderBy(desc(tripExpenses.expenseDate), desc(tripExpenses.createdAt))
      .limit(8),
    db
      .select({
        id: tripPins.id,
        label: tripPins.label,
        category: tripPins.category,
        note: tripPins.note,
      })
      .from(tripPins)
      .where(
        and(
          eq(tripPins.tripId, tripId),
          or(
            ilike(tripPins.label, pattern),
            ilike(tripPins.note, pattern),
            ilike(tripPins.category, pattern),
          ),
        ),
      )
      .orderBy(asc(tripPins.createdAt))
      .limit(6),
  ]);

  if (!tripRow) {
    throw new AppError("NOT_FOUND", "找不到旅程");
  }

  const dayNumberById = new Map(dayRows.map((d) => [d.id, d.dayNumber]));
  const results: TripSearchResultItem[] = [];

  for (const row of itineraryRows) {
    const dayNumber = row.tripDayId
      ? (dayNumberById.get(row.tripDayId) ?? null)
      : null;
    const prefix =
      row.status === "wishlist"
        ? "靈感清單"
        : dayNumber !== null
          ? `Day ${dayNumber}${row.startTime ? ` ${row.startTime}` : ""}`
          : "行程";
    const place =
      row.localName || row.locationName || row.localAddress || row.notes || "";
    const subtitle = [prefix, place].filter(Boolean).join(" · ").slice(0, 80);

    const anchor =
      row.status === "scheduled" && dayNumber !== null
        ? `#day-${dayNumber}`
        : `#item-${row.id}`;

    results.push({
      id: `itinerary:${row.id}`,
      entityType: "itinerary",
      categoryLabel: "行程",
      title: row.title,
      subtitle,
      isPrivate: false,
      target: {
        tab: "itinerary",
        href: `/trips/${tripId}?highlightItem=${encodeURIComponent(row.id)}${anchor}`,
        dayId: row.tripDayId,
        dayNumber,
        itemId: row.id,
      },
    });
  }

  for (const row of ticketRows) {
    const subtitle = [row.provider, row.bookingReference, row.eventDate]
      .filter(Boolean)
      .join(" · ")
      .slice(0, 80);

    results.push({
      id: `ticket:${row.id}`,
      entityType: "ticket",
      categoryLabel: "票證",
      title: row.title,
      subtitle: subtitle || (row.visibility === "private" ? "私人憑證" : "團隊共用票證"),
      isPrivate: row.visibility === "private",
      target: {
        tab: "tickets",
        href: `/trips/${tripId}/tickets?highlight=${encodeURIComponent(row.id)}#ticket-${row.id}`,
        itemId: row.id,
      },
    });
  }

  for (const row of packingRows) {
    results.push({
      id: `packing:${row.id}`,
      entityType: "packing",
      categoryLabel: "打包",
      title: row.title,
      subtitle: `${row.scope === "personal" ? "個人清單" : "團隊清單"} · ${row.category}`,
      isPrivate: row.scope === "personal",
      target: {
        tab: "packing",
        href: `/trips/${tripId}/packing?highlight=${encodeURIComponent(row.id)}#packing-${row.id}`,
        itemId: row.id,
      },
    });
  }

  for (const row of shoppingRows) {
    const subtitle = [
      row.scope === "personal" ? "個人購物" : "團隊採購",
      row.targetStore,
      row.recipientName ? `代購：${row.recipientName}` : null,
    ]
      .filter(Boolean)
      .join(" · ")
      .slice(0, 80);

    results.push({
      id: `shopping:${row.id}`,
      entityType: "shopping",
      categoryLabel: "購物",
      title: row.title,
      subtitle,
      isPrivate: row.scope === "personal",
      target: {
        tab: "shopping",
        href: `/trips/${tripId}/shopping?highlight=${encodeURIComponent(row.id)}#shopping-${row.id}`,
        itemId: row.id,
      },
    });
  }

  for (const row of expenseRows) {
    const grandTotal = row.amountMinor + row.taxOrServiceMinor;
    const formatted = formatMinorAmount(grandTotal, row.currency);
    results.push({
      id: `expense:${row.id}`,
      entityType: "expense",
      categoryLabel: "分帳",
      title: row.title,
      subtitle: `${row.isPersonal ? "純個人記帳" : "團體帳目"} · ${row.expenseDate} · ${formatted}`,
      isPrivate: row.isPersonal,
      target: {
        tab: "expenses",
        href: `/trips/${tripId}/expenses?highlight=${encodeURIComponent(row.id)}#expense-${row.id}`,
        itemId: row.id,
      },
    });
  }

  for (const row of pinRows) {
    results.push({
      id: `pin:${row.id}`,
      entityType: "pin",
      categoryLabel: "地標",
      title: row.label,
      subtitle: [row.category, row.note].filter(Boolean).join(" · ").slice(0, 80),
      isPrivate: false,
      target: {
        tab: "itinerary",
        href: `/trips/${tripId}?view=map&highlightPin=${encodeURIComponent(row.id)}`,
        itemId: row.id,
      },
    });
  }

  const emergency = sanitizeEmergencyInfo(tripRow.emergencyInfo);
  if (emergency) {
    const emergencyFields: Array<{ label: string; value: string | null | undefined }> = [
      { label: "旅遊保險單號", value: emergency.insurancePolicyNumber },
      { label: "24 小時保險熱線", value: emergency.insurance24hHotline },
      { label: "當地醫療電話", value: emergency.localMedicalPhone },
      { label: "當地報警電話", value: emergency.localPolicePhone },
      { label: "駐外代表處電話", value: emergency.consulatePhone },
      { label: "飲食忌口／過敏備註", value: emergency.dietaryRestrictionsNote },
    ];
    for (const field of emergencyFields) {
      if (
        field.value &&
        (field.value.toLowerCase().includes(lowerQuery) ||
          field.label.toLowerCase().includes(lowerQuery))
      ) {
        results.push({
          id: `emergency:${field.label}`,
          entityType: "emergency",
          categoryLabel: "緊急",
          title: `${field.label}：${field.value}`,
          subtitle: "緊急聯絡資訊小卡",
          isPrivate: false,
          target: {
            tab: "emergency",
            href: `/trips/${tripId}`,
          },
        });
      }
    }
  }

  const quickLinks = sanitizeQuickLinks(tripRow.quickLinks);
  for (const link of quickLinks) {
    if (
      link.title.toLowerCase().includes(lowerQuery) ||
      (link.note && link.note.toLowerCase().includes(lowerQuery))
    ) {
      results.push({
        id: `emergency-link:${link.id}`,
        entityType: "emergency",
        categoryLabel: "連結",
        title: link.title,
        subtitle: link.note ?? link.url,
        isPrivate: false,
        target: {
          tab: "emergency",
          href: `/trips/${tripId}`,
        },
      });
    }
  }

  return {
    query,
    results: results.slice(0, 40),
  };
}
