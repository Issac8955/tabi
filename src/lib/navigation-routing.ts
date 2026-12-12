import { isSafeHttpUrl, isValidCoordinates } from "@/lib/maps";

export type NavigationRegion = "south_korea" | "global";

export interface SmartNavigationResult {
  region: NavigationRegion;
  primaryLabel: string;
  primaryUrl: string | null;
  naverWebUrl: string | null;
  googleMapsUrl: string | null;
  appleMapsUrl: string | null;
  copyText: string | null;
}

/**
 * Pure coordinate check for South Korea (Mainland, Jeju, Ulleungdo/Dokdo),
 * excluding nearby Japanese islands such as Tsushima and Kyushu/Fukuoka.
 */
export function isInSouthKorea(
  lat: number | null | undefined,
  lng: number | null | undefined,
): boolean {
  if (!isValidCoordinates(lat, lng)) {
    return false;
  }
  const numLat = lat as number;
  const numLng = lng as number;

  // Jeju Island
  if (numLat >= 33.1 && numLat <= 33.65 && numLng >= 126.1 && numLng <= 127.0) {
    return true;
  }

  // Ulleungdo / Dokdo
  if (numLat >= 37.2 && numLat <= 37.65 && numLng >= 130.7 && numLng <= 131.95) {
    return true;
  }

  // Korean Peninsula mainland (south of DMZ, excluding Tsushima corner)
  if (numLat >= 34.2 && numLat <= 38.65 && numLng >= 125.0 && numLng <= 129.6) {
    if (numLat <= 34.75 && numLng >= 129.15) {
      return false;
    }
    return true;
  }

  return false;
}

/**
 * Builds HTTPS-only smart local navigation URLs:
 * - South Korea: Naver Map Web (`https://map.naver.com/...`, never `nmap://`) + one-click copy text + Google Maps fallback.
 * - Global (Japan, Taiwan, Europe, etc.): Google Maps + Apple Maps web links.
 */
export function buildSmartNavigationLinks(params: {
  mapUrl?: string | null;
  localName?: string | null;
  localAddress?: string | null;
  address?: string | null;
  locationName?: string | null;
  lat?: number | null;
  lng?: number | null;
}): SmartNavigationResult {
  const hasCoords = isValidCoordinates(params.lat, params.lng);
  const region: NavigationRegion = isInSouthKorea(params.lat, params.lng)
    ? "south_korea"
    : "global";

  const queryText =
    params.localAddress?.trim() ||
    params.localName?.trim() ||
    params.address?.trim() ||
    params.locationName?.trim() ||
    null;

  const coordText = hasCoords
    ? `${(params.lat as number).toFixed(6)},${(params.lng as number).toFixed(6)}`
    : null;

  const copyText = queryText ?? coordText;

  const directSafeUrl =
    params.mapUrl && isSafeHttpUrl(params.mapUrl) ? params.mapUrl.trim() : null;

  const googleMapsUrl =
    directSafeUrl ??
    (queryText
      ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(queryText)}`
      : coordText
        ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(coordText)}`
        : null);

  const appleMapsUrl = hasCoords
    ? `https://maps.apple.com/?ll=${encodeURIComponent(coordText!)}${
        queryText ? `&q=${encodeURIComponent(queryText)}` : ""
      }`
    : queryText
      ? `https://maps.apple.com/?q=${encodeURIComponent(queryText)}`
      : null;

  const naverSearchTerm = queryText ?? coordText;
  const naverWebUrl =
    region === "south_korea" && naverSearchTerm
      ? `https://map.naver.com/p/search/${encodeURIComponent(naverSearchTerm)}`
      : null;

  return {
    region,
    primaryLabel: region === "south_korea" ? "Naver Map 網頁" : "Google Maps",
    primaryUrl: region === "south_korea" ? (naverWebUrl ?? googleMapsUrl) : googleMapsUrl,
    naverWebUrl,
    googleMapsUrl,
    appleMapsUrl,
    copyText,
  };
}
