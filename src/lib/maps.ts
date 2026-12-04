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

export function buildGoogleMapsUrl(params: {
  mapUrl?: string | null;
  localAddress?: string | null;
  address?: string | null;
  locationName?: string | null;
}): string | null {
  const directUrl = params.mapUrl?.trim();
  if (directUrl && isSafeHttpUrl(directUrl)) {
    return directUrl;
  }

  const query =
    params.localAddress?.trim() ||
    params.address?.trim() ||
    params.locationName?.trim();

  if (!query) {
    return null;
  }

  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}
