import { addDaysToIsoDate } from "@/lib/date";
import { buildGoogleMapsUrl, isValidCoordinates } from "@/lib/maps";

const UTF8_ENCODER = new TextEncoder();

export interface IcsExportItem {
  uid: string;
  dayNumber: number;
  spanEndDayNumber?: number | null;
  title: string;
  categoryLabel?: string | null;
  startTime: string | null;
  endTime: string | null;
  locationName: string | null;
  address: string | null;
  localAddress: string | null;
  mapUrl: string | null;
  lat: number | null;
  lng: number | null;
  notes: string | null;
}

export function escapeIcsText(raw: string): string {
  return raw
    .replace(/\\/g, "\\\\")
    .replace(/\r\n|\r|\n/g, "\\n")
    .replace(/;/g, "\\;")
    .replace(/,/g, "\\,");
}

function sanitizeParamValue(raw: string): string {
  return raw.replace(/[\r\n;:"\\\u0000-\u001F\u007F]/g, "").trim();
}

export function foldIcsLine(line: string): string {
  if (UTF8_ENCODER.encode(line).length <= 75) {
    return line;
  }

  const lines: string[] = [];
  let current = "";
  let currentBytes = 0;

  for (const ch of line) {
    const chBytes = UTF8_ENCODER.encode(ch).length;
    if (currentBytes + chBytes > 75 && current.length > 0) {
      lines.push(current);
      current = ` ${ch}`;
      currentBytes = 1 + chBytes;
    } else {
      current += ch;
      currentBytes += chBytes;
    }
  }

  if (current.length > 0) {
    lines.push(current);
  }

  return lines.join("\r\n");
}

export function buildSafeIcsContentDisposition(rawTitle: string): string {
  const cleanedUtf8 = rawTitle
    .replace(/[\r\n\u0000-\u001F\u007F"\\/;]+/g, " ")
    .replace(/\.{2,}/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[=+\-@._\s]+/, "")
    .slice(0, 80)
    .trim();

  const safeBase = cleanedUtf8.length > 0 ? cleanedUtf8 : "tabi-itinerary";

  const asciiRaw = safeBase
    .replace(/[^A-Za-z0-9_-]+/g, "-")
    .replace(/-{2,}/g, "-")
    .replace(/^[-_]+|[-_]+$/g, "");
  const asciiBase = asciiRaw.length > 0 ? asciiRaw : "tabi-itinerary";

  const encodedUtf8 = `${encodeURIComponent(safeBase)}.ics`;
  return `attachment; filename="${asciiBase}.ics"; filename*=UTF-8''${encodedUtf8}`;
}

function compactIsoDate(isoDate: string): string {
  return isoDate.replaceAll("-", "");
}

function compactHhMm(hhmm: string): string {
  return `${hhmm.replace(":", "")}00`;
}

function addMinutesToDateAndTime(
  isoDate: string,
  hhmm: string,
  addMinutes: number,
): { date: string; time: string } {
  const [rawH = "0", rawM = "0"] = hhmm.split(":");
  const totalMinutes = Number(rawH) * 60 + Number(rawM) + addMinutes;
  const dayOffset = Math.floor(totalMinutes / 1440);
  const normalizedMinutes = ((totalMinutes % 1440) + 1440) % 1440;
  const nextH = String(Math.floor(normalizedMinutes / 60)).padStart(2, "0");
  const nextM = String(normalizedMinutes % 60).padStart(2, "0");

  return {
    date: dayOffset === 0 ? isoDate : addDaysToIsoDate(isoDate, dayOffset),
    time: `${nextH}:${nextM}`,
  };
}

function formatUtcTimestamp(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, "0");
  const d = String(date.getUTCDate()).padStart(2, "0");
  const h = String(date.getUTCHours()).padStart(2, "0");
  const min = String(date.getUTCMinutes()).padStart(2, "0");
  const s = String(date.getUTCSeconds()).padStart(2, "0");
  return `${y}${m}${d}T${h}${min}${s}Z`;
}

function buildLocationText(item: IcsExportItem): string | null {
  const parts: string[] = [];
  if (item.locationName?.trim()) parts.push(item.locationName.trim());
  if (item.localAddress?.trim()) parts.push(item.localAddress.trim());
  if (
    item.address?.trim() &&
    item.address.trim() !== item.localAddress?.trim()
  ) {
    parts.push(item.address.trim());
  }
  return parts.length > 0 ? parts.join(" · ") : null;
}

export function buildTripIcsCalendar(params: {
  calendarName: string;
  timezone: string;
  startDate: string;
  includeNotes?: boolean;
  dtStampUtc?: Date;
  items: IcsExportItem[];
}): string {
  const {
    calendarName,
    timezone,
    startDate,
    includeNotes = true,
    dtStampUtc = new Date(),
    items,
  } = params;

  const safeTimezone = sanitizeParamValue(timezone) || "UTC";
  const dtStamp = formatUtcTimestamp(dtStampUtc);
  const rawLines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Tabi//Itinerary Calendar//ZH-TW",
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
    `X-WR-CALNAME:${escapeIcsText(calendarName)}`,
    `X-WR-TIMEZONE:${escapeIcsText(safeTimezone)}`,
  ];

  for (const item of items) {
    const eventDate = addDaysToIsoDate(startDate, Math.max(0, item.dayNumber - 1));
    const safeUid = sanitizeParamValue(item.uid) || `tabi-${item.dayNumber}`;
    const summaryText = item.categoryLabel
      ? `[${item.categoryLabel}] ${item.title}`
      : item.title;

    rawLines.push("BEGIN:VEVENT");
    rawLines.push(`UID:${safeUid}@tabi.app`);
    rawLines.push(`DTSTAMP:${dtStamp}`);

    if (
      item.spanEndDayNumber &&
      item.spanEndDayNumber > item.dayNumber
    ) {
      const spanEndDate = addDaysToIsoDate(
        startDate,
        Math.max(0, item.spanEndDayNumber - 1),
      );
      if (item.startTime && item.endTime) {
        const startCompact = `${compactIsoDate(eventDate)}T${compactHhMm(item.startTime)}`;
        const endCompact = `${compactIsoDate(spanEndDate)}T${compactHhMm(item.endTime)}`;
        rawLines.push(`DTSTART;TZID=${safeTimezone}:${startCompact}`);
        rawLines.push(`DTEND;TZID=${safeTimezone}:${endCompact}`);
      } else {
        const exclusiveEndDate = addDaysToIsoDate(spanEndDate, 1);
        rawLines.push(`DTSTART;VALUE=DATE:${compactIsoDate(eventDate)}`);
        rawLines.push(`DTEND;VALUE=DATE:${compactIsoDate(exclusiveEndDate)}`);
      }
    } else if (item.startTime) {
      const startCompact = `${compactIsoDate(eventDate)}T${compactHhMm(item.startTime)}`;
      const endPoint =
        item.endTime && item.endTime > item.startTime
          ? { date: eventDate, time: item.endTime }
          : addMinutesToDateAndTime(eventDate, item.startTime, 60);
      const endCompact = `${compactIsoDate(endPoint.date)}T${compactHhMm(endPoint.time)}`;

      rawLines.push(`DTSTART;TZID=${safeTimezone}:${startCompact}`);
      rawLines.push(`DTEND;TZID=${safeTimezone}:${endCompact}`);
    } else {
      const nextDate = addDaysToIsoDate(eventDate, 1);
      rawLines.push(`DTSTART;VALUE=DATE:${compactIsoDate(eventDate)}`);
      rawLines.push(`DTEND;VALUE=DATE:${compactIsoDate(nextDate)}`);
    }

    rawLines.push(`SUMMARY:${escapeIcsText(summaryText)}`);

    const locationText = buildLocationText(item);
    if (locationText) {
      rawLines.push(`LOCATION:${escapeIcsText(locationText)}`);
    }

    const mapsUrl = buildGoogleMapsUrl({
      mapUrl: item.mapUrl,
      localAddress: item.localAddress,
      address: item.address,
      locationName: item.locationName,
      lat: item.lat,
      lng: item.lng,
    });

    const descParts: string[] = [];
    if (includeNotes && item.notes?.trim()) {
      descParts.push(item.notes.trim());
    }
    if (mapsUrl) {
      descParts.push(`Google Maps: ${mapsUrl}`);
    }
    if (descParts.length > 0) {
      rawLines.push(`DESCRIPTION:${escapeIcsText(descParts.join("\n\n"))}`);
    }

    if (isValidCoordinates(item.lat, item.lng)) {
      rawLines.push(`GEO:${item.lat};${item.lng}`);
    }

    if (mapsUrl) {
      rawLines.push(`URL:${mapsUrl.replace(/[\r\n\u0000-\u001F\u007F]/g, "")}`);
    }

    rawLines.push("END:VEVENT");
  }

  rawLines.push("END:VCALENDAR");

  return `${rawLines.map(foldIcsLine).join("\r\n")}\r\n`;
}
