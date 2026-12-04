const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const MS_PER_DAY = 86_400_000;

function parseIsoDateToUtcMs(isoDate: string): number {
  const match = ISO_DATE_PATTERN.exec(isoDate);
  if (!match) {
    throw new Error(`Invalid ISO date format: ${isoDate}`);
  }

  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const utcMs = Date.UTC(year, month - 1, day);
  const check = new Date(utcMs);

  if (
    check.getUTCFullYear() !== year ||
    check.getUTCMonth() + 1 !== month ||
    check.getUTCDate() !== day
  ) {
    throw new Error(`Invalid calendar date: ${isoDate}`);
  }

  return utcMs;
}

export function isValidIsoDate(value: string): boolean {
  try {
    parseIsoDateToUtcMs(value);
    return true;
  } catch {
    return false;
  }
}

export function calculateTripDayCount(
  startDate: string,
  endDate: string,
): number {
  const startMs = parseIsoDateToUtcMs(startDate);
  const endMs = parseIsoDateToUtcMs(endDate);
  return Math.round((endMs - startMs) / MS_PER_DAY) + 1;
}

export function addDaysToIsoDate(isoDate: string, offsetDays: number): string {
  const baseMs = parseIsoDateToUtcMs(isoDate);
  const target = new Date(baseMs + offsetDays * MS_PER_DAY);
  const year = target.getUTCFullYear();
  const month = String(target.getUTCMonth() + 1).padStart(2, "0");
  const day = String(target.getUTCDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function isValidIanaTimeZone(timeZone: string): boolean {
  const trimmed = timeZone.trim();
  if (!trimmed) {
    return false;
  }

  try {
    new Intl.DateTimeFormat("en-US", { timeZone: trimmed });
    return true;
  } catch {
    return false;
  }
}
