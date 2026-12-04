export interface Coordinates {
  lat: number;
  lng: number;
}

export function isValidCoordinates(
  lat: number | null | undefined,
  lng: number | null | undefined,
): boolean {
  if (
    typeof lat !== "number" ||
    typeof lng !== "number" ||
    !Number.isFinite(lat) ||
    !Number.isFinite(lng)
  ) {
    return false;
  }

  return lat >= -90 && lat <= 90 && lng >= -180 && lng <= 180;
}

export function formatCoordinates(lat: number, lng: number): string {
  return `${lat.toFixed(5)}, ${lng.toFixed(5)}`;
}

function toValidCoordinates(
  rawLat: string | undefined,
  rawLng: string | undefined,
): Coordinates | null {
  if (!rawLat || !rawLng) {
    return null;
  }
  const lat = Number(rawLat);
  const lng = Number(rawLng);
  return isValidCoordinates(lat, lng) ? { lat, lng } : null;
}

function parseCoordinatePairText(value: string): Coordinates | null {
  const match = value
    .trim()
    .match(/^(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)$/);
  if (!match) {
    return null;
  }
  return toValidCoordinates(match[1], match[2]);
}

export function isSafeHttpUrl(rawUrl: string): boolean {
  const trimmed = rawUrl.trim();
  if (!trimmed) {
    return false;
  }

  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "http:" || parsed.protocol === "https:";
  } catch {
    return false;
  }
}

export function parseCoordinatesFromGoogleMapsUrl(
  rawUrl: string,
): Coordinates | null {
  const trimmed = rawUrl.trim();
  if (!isSafeHttpUrl(trimmed)) {
    return null;
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  const fullUrl = parsed.href;

  // 1. Exact Google Maps place pin (!3d<lat>!4d<lng>) takes priority over viewport @
  const dataPinMatch = fullUrl.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/);
  if (dataPinMatch) {
    const coords = toValidCoordinates(dataPinMatch[1], dataPinMatch[2]);
    if (coords) {
      return coords;
    }
  }

  // 2. OpenStreetMap marker query (?mlat=...&mlon=...)
  const mlat = parsed.searchParams.get("mlat");
  const mlon = parsed.searchParams.get("mlon");
  if (mlat && mlon) {
    const coords = toValidCoordinates(mlat, mlon);
    if (coords) {
      return coords;
    }
  }

  // 3. Google Maps & standard coordinate query params
  for (const key of ["q", "query", "ll", "center", "destination"]) {
    const paramValue = parsed.searchParams.get(key);
    if (paramValue) {
      const coords = parseCoordinatePairText(paramValue);
      if (coords) {
        return coords;
      }
    }
  }

  // 4. Google Maps viewport (@lat,lng,...)
  const atMatch = fullUrl.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/);
  if (atMatch) {
    const coords = toValidCoordinates(atMatch[1], atMatch[2]);
    if (coords) {
      return coords;
    }
  }

  // 5. OpenStreetMap hash (#map=zoom/lat/lng)
  const osmHashMatch = parsed.hash.match(
    /^#map=\d+\/(-?\d+(?:\.\d+)?)\/(-?\d+(?:\.\d+)?)/,
  );
  if (osmHashMatch) {
    const coords = toValidCoordinates(osmHashMatch[1], osmHashMatch[2]);
    if (coords) {
      return coords;
    }
  }

  return null;
}

export function buildGoogleMapsUrl(params: {
  mapUrl?: string | null;
  localAddress?: string | null;
  address?: string | null;
  locationName?: string | null;
  lat?: number | null;
  lng?: number | null;
}): string | null {
  const directUrl = params.mapUrl?.trim();
  if (directUrl && isSafeHttpUrl(directUrl)) {
    return directUrl;
  }

  const query =
    params.localAddress?.trim() ||
    params.address?.trim() ||
    params.locationName?.trim();

  if (query) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
  }

  if (isValidCoordinates(params.lat, params.lng)) {
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${params.lat},${params.lng}`)}`;
  }

  return null;
}
