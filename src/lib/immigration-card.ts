import type { EmergencyInfo } from "@/db/schema";
import type { ItineraryItemRecord } from "@/services/itinerary";
import type { TicketDetail } from "@/services/tickets";
import type { TripDayRecord, TripRecord } from "@/services/trips";

export interface ImmigrationFlightInfo {
  title: string;
  flightNumber: string | null;
  bookingReference: string | null;
  eventDate: string | null;
  eventTime: string | null;
}

export interface ImmigrationCardData {
  destination: string;
  tripDates: string;
  hotelName: string | null;
  hotelAddress: string | null;
  postalCode: string | null;
  hotelPhone: string | null;
  inboundFlight: ImmigrationFlightInfo | null;
  outboundFlight: ImmigrationFlightInfo | null;
  emergencyPolicyNumber: string | null;
  emergencyHotline: string | null;
}

function extractPostalCode(rawAddress: string | null | undefined): string | null {
  if (!rawAddress) return null;
  // Matches common postal code formats (JP 123-4567, KR/US/TW 5-6 digits, UK/CA alphanumeric)
  const jpMatch = rawAddress.match(/\b(\d{3}-\d{4})\b/);
  if (jpMatch) return jpMatch[1]!;
  const digitsMatch = rawAddress.match(/\b(\d{5,6})\b/);
  if (digitsMatch) return digitsMatch[1]!;
  return null;
}

function extractFlightNumber(text: string): string | null {
  const match = text.toUpperCase().match(/\b([A-Z]{2}\s?\d{2,4})\b/);
  return match ? match[1]!.replace(/\s+/g, "") : null;
}

/**
 * Extracts Entry Declaration (入境申報速查專卡) fields purely from existing
 * lodging itinerary items, span stays, and flight tickets (zero new DB tables).
 */
export function extractImmigrationCardData(params: {
  trip: TripRecord;
  days: TripDayRecord[];
  items: ItineraryItemRecord[];
  tickets: TicketDetail[];
}): ImmigrationCardData {
  const { trip, days, items, tickets } = params;
  const dayNumberById = new Map(days.map((d) => [d.id, d.dayNumber]));

  const lodgingItems = items
    .filter(
      (item) =>
        item.status === "scheduled" &&
        !item.isPlanB &&
        item.category === "lodging" &&
        item.bookingStatus !== "cancelled",
    )
    .sort((a, b) => {
      const aDay = (a.tripDayId ? dayNumberById.get(a.tripDayId) : undefined) ?? 999;
      const bDay = (b.tripDayId ? dayNumberById.get(b.tripDayId) : undefined) ?? 999;
      if (aDay !== bDay) return aDay - bDay;
      return a.sortOrder - b.sortOrder;
    });

  const firstLodging = lodgingItems[0] ?? null;
  const lodgingTickets = tickets
    .filter((t) => t.ticketType === "lodging")
    .sort((a, b) => (a.eventDate ?? "9999").localeCompare(b.eventDate ?? "9999"));
  const firstLodgingTicket = lodgingTickets[0] ?? null;

  const hotelName =
    firstLodging?.localName?.trim() ||
    firstLodging?.locationName?.trim() ||
    firstLodging?.title?.trim() ||
    firstLodgingTicket?.title?.trim() ||
    null;

  const hotelAddress =
    firstLodging?.localAddress?.trim() ||
    firstLodging?.address?.trim() ||
    null;

  const postalCode = extractPostalCode(hotelAddress);
  const hotelPhone = firstLodging?.localPhone?.trim() || null;

  // Extract inbound & outbound flights from tickets first, falling back to flight itinerary items.
  const flightTickets = tickets
    .filter((t) => t.ticketType === "flight")
    .sort((a, b) => {
      const dateCmp = (a.eventDate ?? "9999").localeCompare(
        b.eventDate ?? "9999",
      );
      if (dateCmp !== 0) return dateCmp;
      return (a.eventTime ?? "99:99").localeCompare(b.eventTime ?? "99:99");
    });

  const flightItems = items
    .filter(
      (item) =>
        item.status === "scheduled" &&
        !item.isPlanB &&
        item.category === "flight" &&
        item.bookingStatus !== "cancelled",
    )
    .sort((a, b) => {
      const aDay = (a.tripDayId ? dayNumberById.get(a.tripDayId) : undefined) ?? 999;
      const bDay = (b.tripDayId ? dayNumberById.get(b.tripDayId) : undefined) ?? 999;
      if (aDay !== bDay) return aDay - bDay;
      return a.sortOrder - b.sortOrder;
    });

  const toTicketFlight = (ticket: TicketDetail): ImmigrationFlightInfo => ({
    title: ticket.title,
    flightNumber:
      extractFlightNumber(ticket.title) ??
      extractFlightNumber(ticket.seatOrRefDetail ?? "") ??
      null,
    bookingReference: ticket.bookingReference ?? ticket.structuredMeta?.pnrNumber ?? null,
    eventDate: ticket.eventDate ?? null,
    eventTime: ticket.eventTime ?? null,
  });

  const toItemFlight = (item: ItineraryItemRecord): ImmigrationFlightInfo => ({
    title: item.title,
    flightNumber:
      extractFlightNumber(item.title) ??
      extractFlightNumber(item.transitMeta?.lineName ?? "") ??
      null,
    bookingReference: null,
    eventDate: null,
    eventTime: item.startTime ?? null,
  });

  let inboundFlight: ImmigrationFlightInfo | null = null;
  let outboundFlight: ImmigrationFlightInfo | null = null;

  if (flightTickets.length > 0) {
    inboundFlight = toTicketFlight(flightTickets[0]!);
    if (flightTickets.length > 1) {
      outboundFlight = toTicketFlight(flightTickets[flightTickets.length - 1]!);
    }
  } else if (flightItems.length > 0) {
    inboundFlight = toItemFlight(flightItems[0]!);
    if (flightItems.length > 1) {
      outboundFlight = toItemFlight(flightItems[flightItems.length - 1]!);
    }
  }

  const emergency: EmergencyInfo | null = trip.emergencyInfo ?? null;

  return {
    destination: trip.destination,
    tripDates: `${trip.startDate} → ${trip.endDate}`,
    hotelName,
    hotelAddress,
    postalCode,
    hotelPhone,
    inboundFlight,
    outboundFlight,
    emergencyPolicyNumber: emergency?.insurancePolicyNumber?.trim() || null,
    emergencyHotline: emergency?.insurance24hHotline?.trim() || null,
  };
}
