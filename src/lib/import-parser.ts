import type { ItineraryCategory } from "@/lib/constants";
import { MAX_BATCH_IMPORT_ITEMS } from "@/lib/validations/itinerary";

export interface ParsedPlainTextItineraryItem {
  title: string;
  category: ItineraryCategory;
  startTime: string | null;
  endTime: string | null;
}

export interface PlainTextParseResult {
  items: ParsedPlainTextItineraryItem[];
  totalValidLines: number;
  exceedsLimit: boolean;
}

function normalizeTimeToken(hourRaw: string, minuteRaw: string): string | null {
  const hour = Number(hourRaw);
  const minute = Number(minuteRaw);
  if (
    !Number.isInteger(hour) ||
    !Number.isInteger(minute) ||
    hour < 0 ||
    hour > 23 ||
    minute < 0 ||
    minute > 59
  ) {
    return null;
  }
  return `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`;
}

export function guessItineraryCategory(title: string): ItineraryCategory {
  const lower = title.toLowerCase();

  if (
    /(航班|機場|登機|起飛|降落|flight|airport|airline|\b[a-z]{2}\d{2,4}\b)/i.test(
      lower,
    )
  ) {
    return "flight";
  }

  if (
    /(飯店|酒店|旅館|民宿|check.?in|check.?out|hotel|hostel|ryokan|resort|住宿)/i.test(
      lower,
    )
  ) {
    return "lodging";
  }

  if (
    /(jr|新幹線|地鐵|電車|巴士|公車|機場快線|接駁|渡輪|搭車|火車|車站|shinkansen|train|bus|subway|metro|ferry|taxi|uber|transit)/i.test(
      lower,
    )
  ) {
    return "transit";
  }

  if (
    /(早餐|午餐|晚餐|宵夜|拉麵|壽司|燒肉|居酒屋|咖啡|甜點|湯咖哩|餐廳|美食|吃|cafe|coffee|ramen|sushi|dinner|lunch|breakfast)/i.test(
      lower,
    )
  ) {
    return "food";
  }

  if (
    /(逛街|購物|百貨|藥妝|outlet|mall|market|shopping|唐吉訶德|免稅)/i.test(
      lower,
    )
  ) {
    return "shopping";
  }

  return "attraction";
}

export function parsePlainTextItineraryLines(
  rawText: string,
): PlainTextParseResult {
  const lines = rawText
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.replace(/\u3000/g, " ").trim())
    .filter((line) => line.length > 0);

  const parsedItems: ParsedPlainTextItineraryItem[] = [];

  for (const rawLine of lines) {
    // Strip bullet markers (-, *, •, ・, 1., 1), (1), [1])
    let rest = rawLine
      .replace(/^(?:[-*•・]+|\(?\d+[.)、]\s*|\[?\d+\]\s*)\s*/, "")
      .trim();

    if (!rest) {
      continue;
    }

    let startTime: string | null = null;
    let endTime: string | null = null;

    // Match optional bracketed or plain time range at line start:
    // e.g. "09:00 札幌時計台", "9:30-11:00 逛街", "[12:30~13:30] 湯咖哩", "14:00 - 15:30 ..."
    const rangeMatch =
      /^[\[\(]?(\d{1,2})[:：](\d{2})(?:\s*[-–—~～至]\s*(\d{1,2})[:：](\d{2}))?[\]\)]?(?:\s+|[:：-]\s*|\u3000+)(.+)$/.exec(
        rest,
      );

    if (rangeMatch) {
      const candidateStart = normalizeTimeToken(rangeMatch[1]!, rangeMatch[2]!);
      if (candidateStart) {
        const candidateEnd =
          rangeMatch[3] && rangeMatch[4]
            ? normalizeTimeToken(rangeMatch[3], rangeMatch[4])
            : null;
        const body = rangeMatch[5]!.trim();
        if (body.length > 0) {
          startTime = candidateStart;
          endTime =
            candidateEnd && candidateEnd >= candidateStart ? candidateEnd : null;
          rest = body;
        }
      }
    }

    const title = rest.slice(0, 120).trim();
    if (!title) {
      continue;
    }

    parsedItems.push({
      title,
      category: guessItineraryCategory(title),
      startTime,
      endTime,
    });
  }

  return {
    items: parsedItems.slice(0, MAX_BATCH_IMPORT_ITEMS),
    totalValidLines: parsedItems.length,
    exceedsLimit: parsedItems.length > MAX_BATCH_IMPORT_ITEMS,
  };
}

export function extractPlaceNameFromGoogleMapsUrl(
  rawUrl: string,
): string | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return null;
  }

  // 1. /maps/place/<Place+Name>/...
  const placeMatch = /\/maps\/place\/([^/]+)/.exec(parsed.pathname);
  if (placeMatch?.[1]) {
    try {
      const decoded = decodeURIComponent(placeMatch[1].replace(/\+/g, " ")).trim();
      if (decoded.length > 0) {
        return decoded.slice(0, 120);
      }
    } catch {
      // Ignore malformed percent-encoding
    }
  }

  // 2. ?q=<Place Name> when not pure "lat,lng"
  const q = parsed.searchParams.get("q")?.trim();
  if (q && !/^-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$/.test(q)) {
    return q.slice(0, 120);
  }

  const query = parsed.searchParams.get("query")?.trim();
  if (query && !/^-?\d+(?:\.\d+)?\s*,\s*-?\d+(?:\.\d+)?$/.test(query)) {
    return query.slice(0, 120);
  }

  return null;
}
