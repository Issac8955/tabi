import dns from "node:dns";
import net from "node:net";
import { extractPlaceNameFromGoogleMapsUrl } from "@/lib/import-parser";
import { parseCoordinatesFromGoogleMapsUrl } from "@/lib/maps";
import { resolveMapUrlSchema } from "@/lib/validations/itinerary";
import { AppError } from "./errors";
import { requireTripRole } from "./permissions";

export const ALLOWED_GOOGLE_MAPS_HOSTS = new Set([
  "maps.app.goo.gl",
  "goo.gl",
  "maps.google.com",
  "www.google.com",
]);

const MAX_REDIRECT_HOPS = 3;
const RESOLVE_TIMEOUT_MS = 4000;

export interface LookupAddress {
  address: string;
  family: number;
}

export type HostLookupFn = (hostname: string) => Promise<LookupAddress[]>;

export interface ResolveGoogleMapsUrlDeps {
  lookupHost?: HostLookupFn;
  fetchFn?: typeof fetch;
  timeoutMs?: number;
  maxHops?: number;
}

export type ResolveGoogleMapsUrlResult =
  | {
      resolved: true;
      resolvedUrl: string;
      placeName: string | null;
      lat: number;
      lng: number;
    }
  | {
      resolved: false;
      reason:
        | "consent_blocked"
        | "coordinates_not_found"
        | "upstream_unavailable";
      resolvedUrl: string;
      placeName: string | null;
      message: string;
    };

function ipv4StringToInt(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) {
    return null;
  }
  let acc = 0;
  for (const part of parts) {
    if (!/^\d{1,3}$/.test(part)) {
      return null;
    }
    const octet = Number(part);
    if (!Number.isInteger(octet) || octet < 0 || octet > 255) {
      return null;
    }
    acc = (acc << 8) | octet;
  }
  return acc >>> 0;
}

function isBlockedIpv4Int(ipInt: number): boolean {
  const firstOctet = (ipInt >>> 24) & 0xff;
  const secondOctet = (ipInt >>> 16) & 0xff;

  if (firstOctet === 0) return true; // 0.0.0.0/8 ("this network")
  if (firstOctet === 10) return true; // 10.0.0.0/8 (RFC1918)
  if (firstOctet === 100 && secondOctet >= 64 && secondOctet <= 127) return true; // 100.64.0.0/10 (CGNAT)
  if (firstOctet === 127) return true; // 127.0.0.0/8 (loopback)
  if (firstOctet === 169 && secondOctet === 254) return true; // 169.254.0.0/16 (link-local / cloud metadata)
  if (firstOctet === 172 && secondOctet >= 16 && secondOctet <= 31) return true; // 172.16.0.0/12 (RFC1918)
  if (firstOctet === 192 && secondOctet === 168) return true; // 192.168.0.0/16 (RFC1918)
  if (firstOctet === 192 && secondOctet === 0 && ((ipInt >>> 8) & 0xff) === 0) return true; // 192.0.0.0/24
  if (firstOctet === 192 && secondOctet === 0 && ((ipInt >>> 8) & 0xff) === 2) return true; // 192.0.2.0/24 (TEST-NET-1)
  if (firstOctet === 198 && (secondOctet === 18 || secondOctet === 19)) return true; // 198.18.0.0/15 (benchmark)
  if (firstOctet >= 224) return true; // 224.0.0.0/4 multicast + 240.0.0.0/4 reserved
  return false;
}

function expandIpv6ToWords(ip: string): number[] | null {
  const withoutZone = ip.split("%")[0]!.toLowerCase();
  if (!withoutZone) {
    return null;
  }

  let working = withoutZone;
  // Handle embedded IPv4 suffix (e.g. ::ffff:127.0.0.1 or ::127.0.0.1)
  const lastColon = working.lastIndexOf(":");
  if (lastColon !== -1 && working.slice(lastColon + 1).includes(".")) {
    const ipv4Int = ipv4StringToInt(working.slice(lastColon + 1));
    if (ipv4Int === null) {
      return null;
    }
    const high = ((ipv4Int >>> 16) & 0xffff).toString(16);
    const low = (ipv4Int & 0xffff).toString(16);
    working = `${working.slice(0, lastColon)}:${high}:${low}`;
  }

  const doubleColonParts = working.split("::");
  if (doubleColonParts.length > 2) {
    return null;
  }

  const head = doubleColonParts[0]
    ? doubleColonParts[0].split(":").filter((p) => p.length > 0)
    : [];
  const tail =
    doubleColonParts.length === 2 && doubleColonParts[1]
      ? doubleColonParts[1].split(":").filter((p) => p.length > 0)
      : [];

  if (doubleColonParts.length === 1 && head.length !== 8) {
    return null;
  }
  if (doubleColonParts.length === 2 && head.length + tail.length >= 8) {
    return null;
  }

  const missingZeros =
    doubleColonParts.length === 2 ? 8 - head.length - tail.length : 0;
  const groups = [
    ...head,
    ...Array.from({ length: missingZeros }, () => "0"),
    ...tail,
  ];

  if (groups.length !== 8) {
    return null;
  }

  const words: number[] = [];
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/.test(group)) {
      return null;
    }
    words.push(Number.parseInt(group, 16));
  }
  return words;
}

export function isBlockedIpAddress(rawIp: string): boolean {
  const ip = rawIp.trim().replace(/^\[|\]$/g, "");
  const version = net.isIP(ip.split("%")[0] ?? ip);

  if (version === 4) {
    const ipv4Int = ipv4StringToInt(ip);
    return ipv4Int === null ? true : isBlockedIpv4Int(ipv4Int);
  }

  if (version === 6) {
    const words = expandIpv6ToWords(ip);
    if (!words) {
      return true;
    }

    const isAllZero = words.every((w) => w === 0);
    if (isAllZero) return true; // ::

    const isLoopback =
      words[0] === 0 &&
      words[1] === 0 &&
      words[2] === 0 &&
      words[3] === 0 &&
      words[4] === 0 &&
      words[5] === 0 &&
      words[6] === 0 &&
      words[7] === 1;
    if (isLoopback) return true; // ::1

    // IPv4-mapped IPv6 ::ffff:0:0/96
    const isIpv4Mapped =
      words[0] === 0 &&
      words[1] === 0 &&
      words[2] === 0 &&
      words[3] === 0 &&
      words[4] === 0 &&
      words[5] === 0xffff;
    if (isIpv4Mapped) {
      const embeddedIpv4 = ((words[6]! << 16) | words[7]!) >>> 0;
      return isBlockedIpv4Int(embeddedIpv4);
    }

    // IPv4-compatible ::w.x.y.z
    const isIpv4Compatible =
      words[0] === 0 &&
      words[1] === 0 &&
      words[2] === 0 &&
      words[3] === 0 &&
      words[4] === 0 &&
      words[5] === 0;
    if (isIpv4Compatible) {
      const embeddedIpv4 = ((words[6]! << 16) | words[7]!) >>> 0;
      return isBlockedIpv4Int(embeddedIpv4);
    }

    // NAT64 64:ff9b::/96
    if (words[0] === 0x0064 && words[1] === 0xff9b) {
      const embeddedIpv4 = ((words[6]! << 16) | words[7]!) >>> 0;
      return isBlockedIpv4Int(embeddedIpv4);
    }

    // Unique local fc00::/7
    if ((words[0]! & 0xfe00) === 0xfc00) return true;

    // Link-local fe80::/10
    if ((words[0]! & 0xffc0) === 0xfe80) return true;

    // Multicast ff00::/8
    if ((words[0]! & 0xff00) === 0xff00) return true;

    return false;
  }

  return true;
}

function isGoogleConsentUrl(url: URL): boolean {
  const host = url.hostname.toLowerCase();
  return (
    host === "consent.google.com" ||
    host.endsWith(".consent.google.com") ||
    url.pathname.startsWith("/consent")
  );
}

function assertAllowedMapsUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    throw new AppError("VALIDATION_ERROR", "請輸入有效的 HTTPS Google Maps 網址");
  }

  if (parsed.protocol !== "https:") {
    throw new AppError(
      "VALIDATION_ERROR",
      "僅允許 HTTPS 協定的 Google Maps 分享網址",
    );
  }

  if (parsed.username || parsed.password) {
    throw new AppError("VALIDATION_ERROR", "網址不可包含帳號或密碼驗證資訊");
  }

  if (parsed.port && parsed.port !== "443") {
    throw new AppError("VALIDATION_ERROR", "網址不可指定非標準通訊埠");
  }

  const host = parsed.hostname.toLowerCase();
  if (net.isIP(host) !== 0 || !ALLOWED_GOOGLE_MAPS_HOSTS.has(host)) {
    throw new AppError(
      "VALIDATION_ERROR",
      "僅支援 Google Maps 官方網域（maps.app.goo.gl、goo.gl、maps.google.com、www.google.com）",
    );
  }

  return parsed;
}

const defaultLookupHost: HostLookupFn = async (hostname) => {
  return dns.promises.lookup(hostname, { all: true });
};

async function assertDnsPublicIps(
  hostname: string,
  lookupHost: HostLookupFn,
): Promise<void> {
  let records: LookupAddress[];
  try {
    records = await lookupHost(hostname);
  } catch {
    throw new AppError("VALIDATION_ERROR", "無法解析 Google Maps 網域位址");
  }

  if (!Array.isArray(records) || records.length === 0) {
    throw new AppError("VALIDATION_ERROR", "無法解析 Google Maps 網域位址");
  }

  for (const record of records) {
    if (!record.address || isBlockedIpAddress(record.address)) {
      throw new AppError(
        "VALIDATION_ERROR",
        "目標網址解析結果位於受保護的內網或保留網段，已封鎖連線",
      );
    }
  }
}

export async function resolveGoogleMapsUrl(
  rawUrl: string,
  deps?: ResolveGoogleMapsUrlDeps,
): Promise<ResolveGoogleMapsUrlResult> {
  const parsedInput = resolveMapUrlSchema.safeParse({ url: rawUrl });
  if (!parsedInput.success) {
    throw new AppError(
      "VALIDATION_ERROR",
      parsedInput.error.issues[0]?.message ?? "請貼上有效的 Google Maps 網址",
    );
  }

  const lookupHost = deps?.lookupHost ?? defaultLookupHost;
  const fetchFn = deps?.fetchFn ?? fetch;
  const timeoutMs = deps?.timeoutMs ?? RESOLVE_TIMEOUT_MS;
  const maxHops = deps?.maxHops ?? MAX_REDIRECT_HOPS;

  let currentUrl = assertAllowedMapsUrl(parsedInput.data.url);

  // If the user already pasted a full Google Maps URL with coordinates, extract after allowlist check
  const directCoords = parseCoordinatesFromGoogleMapsUrl(currentUrl.href);
  if (directCoords) {
    return {
      resolved: true,
      resolvedUrl: currentUrl.href,
      placeName: extractPlaceNameFromGoogleMapsUrl(currentUrl.href),
      lat: directCoords.lat,
      lng: directCoords.lng,
    };
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  try {
    for (let hop = 0; hop <= maxHops; hop += 1) {
      await assertDnsPublicIps(currentUrl.hostname.toLowerCase(), lookupHost);

      let response: Response;
      try {
        response = await fetchFn(currentUrl.href, {
          method: "GET",
          redirect: "manual",
          signal: controller.signal,
          headers: {
            "User-Agent": "TabiItineraryBot/1.0 (+https://tabi.app)",
            Accept: "text/html,application/xhtml+xml",
          },
        });
      } catch {
        return {
          resolved: false,
          reason: "upstream_unavailable",
          resolvedUrl: currentUrl.href,
          placeName: extractPlaceNameFromGoogleMapsUrl(currentUrl.href),
          message:
            "目前無法連線解析該短網址，請改貼含經緯度的完整 Google Maps 網址，或在欄位手動輸入／地圖點選座標。",
        };
      }

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get("location");
        if (!location) {
          break;
        }

        let nextUrl: URL;
        try {
          nextUrl = new URL(location, currentUrl);
        } catch {
          throw new AppError("VALIDATION_ERROR", "短網址重導向目標格式無效");
        }

        if (isGoogleConsentUrl(nextUrl)) {
          return {
            resolved: false,
            reason: "consent_blocked",
            resolvedUrl: currentUrl.href,
            placeName: null,
            message:
              "Google Maps 短網址導向隱私同意頁面（Consent），無法自動擷取座標；請在 Google Maps 打開地點後複製完整網址或長按複製經緯度。",
          };
        }

        if (hop >= maxHops) {
          throw new AppError(
            "VALIDATION_ERROR",
            `Google Maps 短網址重導向次數超過上限（最多 ${maxHops} 跳）`,
          );
        }

        currentUrl = assertAllowedMapsUrl(nextUrl.href);
        const redirectedCoords = parseCoordinatesFromGoogleMapsUrl(currentUrl.href);
        if (redirectedCoords) {
          return {
            resolved: true,
            resolvedUrl: currentUrl.href,
            placeName: extractPlaceNameFromGoogleMapsUrl(currentUrl.href),
            lat: redirectedCoords.lat,
            lng: redirectedCoords.lng,
          };
        }
        continue;
      }

      // Non-redirect response: check final URL (if any) and place name
      const finalCoords = parseCoordinatesFromGoogleMapsUrl(currentUrl.href);
      if (finalCoords) {
        return {
          resolved: true,
          resolvedUrl: currentUrl.href,
          placeName: extractPlaceNameFromGoogleMapsUrl(currentUrl.href),
          lat: finalCoords.lat,
          lng: finalCoords.lng,
        };
      }

      return {
        resolved: false,
        reason: "coordinates_not_found",
        resolvedUrl: currentUrl.href,
        placeName: extractPlaceNameFromGoogleMapsUrl(currentUrl.href),
        message:
          "已解析網址但未在連結中找到經緯度座標，請改貼含「@緯度,經度」的完整網址或於地圖手動點選。",
      };
    }

    return {
      resolved: false,
      reason: "coordinates_not_found",
      resolvedUrl: currentUrl.href,
      placeName: extractPlaceNameFromGoogleMapsUrl(currentUrl.href),
      message:
        "未能從短網址擷取座標，請改貼完整 Google Maps 網址或手動點選座標。",
    };
  } finally {
    clearTimeout(timer);
  }
}

export async function resolveTripGoogleMapsUrl(
  userId: string,
  tripId: string,
  rawUrl: string,
  deps?: ResolveGoogleMapsUrlDeps,
): Promise<ResolveGoogleMapsUrlResult> {
  await requireTripRole(userId, tripId, ["owner", "editor"]);
  return resolveGoogleMapsUrl(rawUrl, deps);
}
