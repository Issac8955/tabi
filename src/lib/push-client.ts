export interface BrowserPushSupport {
  supported: boolean;
  isIosNonStandalone: boolean;
  isSecureContext: boolean;
  permission: NotificationPermission | "unsupported";
  reason?: "ios-non-standalone" | "insecure-context" | "unsupported";
}

export type SubscribePushResult =
  | { ok: true; endpoint: string }
  | {
      ok: false;
      reason:
        | "unsupported"
        | "ios-non-standalone"
        | "denied"
        | "missing-vapid-key"
        | "sw-unavailable"
        | "subscribe-failed"
        | "api-failed";
      message: string;
    };

const SW_READY_TIMEOUT_MS = 500;

/**
 * Converts a URL-safe Base64 VAPID public key string into an ArrayBuffer-backed
 * Uint8Array suitable for `PushManager.subscribe({ applicationServerKey })`.
 */
export function urlBase64ToUint8Array(
  base64String: string,
): Uint8Array<ArrayBuffer> {
  const trimmed = base64String.trim();
  const padding = "=".repeat((4 - (trimmed.length % 4)) % 4);
  const base64 = (trimmed + padding).replace(/-/g, "+").replace(/_/g, "/");

  let binary: string;
  if (typeof atob === "function") {
    binary = atob(base64);
  } else {
    binary = Buffer.from(base64, "base64").toString("binary");
  }

  const buffer = new ArrayBuffer(binary.length);
  const output = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    output[i] = binary.charCodeAt(i);
  }
  return output;
}

function uint8ArrayToBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]!);
  }
  const base64 =
    typeof btoa === "function"
      ? btoa(binary)
      : Buffer.from(bytes).toString("base64");
  return base64.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * Returns true when running on iOS / iPadOS inside a normal browser tab
 * (i.e. NOT installed to Home Screen in standalone PWA mode).
 */
export function isIosNonStandalonePwa(): boolean {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return false;
  }

  const ua = navigator.userAgent ?? "";
  const isIosDevice =
    /iPhone|iPad|iPod/i.test(ua) ||
    (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

  if (!isIosDevice) {
    return false;
  }

  const navWithStandalone = navigator as Navigator & { standalone?: boolean };
  const isStandalone =
    Boolean(window.matchMedia?.("(display-mode: standalone)").matches) ||
    Boolean(navWithStandalone.standalone);

  return !isStandalone;
}

/**
 * Checks whether the current browser context supports Web Push notifications.
 */
export function getBrowserPushSupport(): BrowserPushSupport {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return {
      supported: false,
      isIosNonStandalone: false,
      isSecureContext: false,
      permission: "unsupported",
      reason: "unsupported",
    };
  }

  const iosNonStandalone = isIosNonStandalonePwa();
  const isSecureContext = Boolean(window.isSecureContext);
  const hasNotification = "Notification" in window;
  const hasServiceWorker = "serviceWorker" in navigator;
  const hasPushManager = "PushManager" in window;
  const permission: NotificationPermission | "unsupported" = hasNotification
    ? window.Notification.permission
    : "unsupported";

  if (iosNonStandalone) {
    return {
      supported: false,
      isIosNonStandalone: true,
      isSecureContext,
      permission,
      reason: "ios-non-standalone",
    };
  }

  if (!isSecureContext) {
    return {
      supported: false,
      isIosNonStandalone: false,
      isSecureContext: false,
      permission,
      reason: "insecure-context",
    };
  }

  if (!hasNotification || !hasServiceWorker || !hasPushManager) {
    return {
      supported: false,
      isIosNonStandalone: false,
      isSecureContext,
      permission,
      reason: "unsupported",
    };
  }

  return {
    supported: true,
    isIosNonStandalone: false,
    isSecureContext: true,
    permission,
  };
}

export function buildFriendlyDeviceLabel(userAgent?: string): string {
  const ua = (
    userAgent ??
    (typeof navigator !== "undefined" ? navigator.userAgent : "")
  ).trim();
  if (!ua) {
    return "Web 瀏覽器";
  }

  const os = /iPhone/i.test(ua)
    ? "iPhone"
    : /iPad/i.test(ua)
      ? "iPad"
      : /Android/i.test(ua)
        ? "Android"
        : /Macintosh|Mac OS X/i.test(ua)
          ? "macOS"
          : /Windows/i.test(ua)
            ? "Windows"
            : /Linux/i.test(ua)
              ? "Linux"
              : "Web";

  const browser = /Edg\//i.test(ua)
    ? "Edge"
    : /Chrome\//i.test(ua) && !/Chromium/i.test(ua)
      ? "Chrome"
      : /Firefox\//i.test(ua)
        ? "Firefox"
        : /Safari\//i.test(ua) && !/Chrome\//i.test(ua)
          ? "Safari"
          : "Browser";

  return `${os} · ${browser}`.slice(0, 120);
}

async function resolveServiceWorkerReadyWithTimeout(
  sw: ServiceWorkerContainer,
  timeoutMs = SW_READY_TIMEOUT_MS,
): Promise<ServiceWorkerRegistration | null> {
  if (!sw.ready) {
    return null;
  }

  let timer: ReturnType<typeof setTimeout> | null = null;
  try {
    const result = await Promise.race<ServiceWorkerRegistration | null>([
      sw.ready.catch(() => null),
      new Promise<null>((resolve) => {
        timer = setTimeout(() => resolve(null), timeoutMs);
      }),
    ]);
    return result ?? null;
  } catch {
    return null;
  } finally {
    if (timer !== null) {
      clearTimeout(timer);
    }
  }
}

async function getPushServiceWorkerRegistration(options?: {
  registerIfMissing?: boolean;
}): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) {
    return null;
  }

  const sw = navigator.serviceWorker;

  try {
    if (typeof sw.getRegistration === "function") {
      const existing = await sw.getRegistration();
      if (existing) {
        return existing;
      }
    }
  } catch {
    // Fall through to ready / register attempts
  }

  const readyReg = await resolveServiceWorkerReadyWithTimeout(sw);
  if (readyReg) {
    return readyReg;
  }

  if (options?.registerIfMissing && typeof sw.register === "function") {
    try {
      const registered = await sw.register("/sw.js", { scope: "/" });
      if (registered) {
        return registered;
      }
    } catch {
      return null;
    }
  }

  return null;
}

/**
 * Safely retrieves the active Web Push subscription on this device, if any.
 * Never hangs if no Service Worker is registered.
 */
export async function getActivePushSubscription(): Promise<PushSubscription | null> {
  try {
    const registration = await getPushServiceWorkerRegistration({
      registerIfMissing: false,
    });
    if (!registration?.pushManager) {
      return null;
    }
    const subscription = await registration.pushManager.getSubscription();
    return subscription ?? null;
  } catch {
    return null;
  }
}

function extractSubscriptionKeys(subscription: PushSubscription): {
  endpoint: string;
  p256dh: string;
  auth: string;
} | null {
  const json =
    typeof subscription.toJSON === "function" ? subscription.toJSON() : null;
  const endpoint = (json?.endpoint ?? subscription.endpoint ?? "").trim();

  let p256dh = json?.keys?.p256dh?.trim() ?? "";
  let auth = json?.keys?.auth?.trim() ?? "";

  if ((!p256dh || !auth) && typeof subscription.getKey === "function") {
    const p256dhBuf = subscription.getKey("p256dh");
    const authBuf = subscription.getKey("auth");
    if (!p256dh && p256dhBuf) {
      p256dh = uint8ArrayToBase64Url(new Uint8Array(p256dhBuf));
    }
    if (!auth && authBuf) {
      auth = uint8ArrayToBase64Url(new Uint8Array(authBuf));
    }
  }

  if (!endpoint || !p256dh || !auth) {
    return null;
  }

  return { endpoint, p256dh, auth };
}

/**
 * Requests browser notification permission, subscribes the current device to
 * Web Push via the Service Worker PushManager, and persists the subscription
 * to `POST /api/push/subscriptions`.
 */
export async function subscribeCurrentDeviceToPush(
  vapidPublicKey: string,
): Promise<SubscribePushResult> {
  const trimmedKey = vapidPublicKey.trim();
  if (!trimmedKey) {
    return {
      ok: false,
      reason: "missing-vapid-key",
      message: "目前環境未設定系統推播金鑰。",
    };
  }

  const support = getBrowserPushSupport();
  if (support.isIosNonStandalone) {
    return {
      ok: false,
      reason: "ios-non-standalone",
      message:
        "在 iPhone 上需先透過 Safari 分享選單「加入主畫面」開啟 Tabi，才能接收系統推播。",
    };
  }

  if (!support.supported) {
    return {
      ok: false,
      reason: "unsupported",
      message: "目前瀏覽器環境不支援系統推播（站內通知仍正常運作）。",
    };
  }

  let permission: NotificationPermission = window.Notification.permission;
  if (permission === "default") {
    try {
      permission = await window.Notification.requestPermission();
    } catch {
      return {
        ok: false,
        reason: "denied",
        message: "無法取得系統通知權限，請稍後再試。",
      };
    }
  }

  if (permission !== "granted") {
    return {
      ok: false,
      reason: "denied",
      message: "瀏覽器未允許通知權限，請於網站設定中開啟後再試。",
    };
  }

  const registration = await getPushServiceWorkerRegistration({
    registerIfMissing: true,
  });
  if (!registration?.pushManager) {
    return {
      ok: false,
      reason: "sw-unavailable",
      message: "目前未能啟用背景推播服務，請重新整理頁面後再試。",
    };
  }

  let subscription: PushSubscription | null = null;
  try {
    subscription = await registration.pushManager.getSubscription();
    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(trimmedKey),
      });
    }
  } catch {
    return {
      ok: false,
      reason: "subscribe-failed",
      message: "建立裝置推播訂閱失敗，請確認瀏覽器設定或稍後再試。",
    };
  }

  const extracted = subscription ? extractSubscriptionKeys(subscription) : null;
  if (!extracted) {
    return {
      ok: false,
      reason: "subscribe-failed",
      message: "無法讀取裝置推播金鑰，請稍後再試。",
    };
  }

  try {
    const response = await fetch("/api/push/subscriptions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        endpoint: extracted.endpoint,
        keys: {
          p256dh: extracted.p256dh,
          auth: extracted.auth,
        },
        userAgent: buildFriendlyDeviceLabel(navigator.userAgent),
      }),
    });

    const body = (await response.json().catch(() => null)) as {
      ok?: boolean;
      message?: string;
    } | null;

    if (!response.ok || body?.ok === false) {
      return {
        ok: false,
        reason: "api-failed",
        message: body?.message ?? "儲存裝置推播訂閱失敗，請稍後再試。",
      };
    }

    return { ok: true, endpoint: extracted.endpoint };
  } catch {
    return {
      ok: false,
      reason: "api-failed",
      message: "網路連線異常，未能儲存裝置推播訂閱。",
    };
  }
}

/**
 * Unsubscribes the current device from Web Push and deletes its server-side
 * subscription record BEFORE Better Auth session termination.
 *
 * Strictly non-throwing: safe to run in the unified logout cleanup chain even
 * when offline or when Service Worker / PushManager is unavailable.
 */
export async function cleanupPushSubscriptionOnSignOut(): Promise<void> {
  try {
    const subscription = await getActivePushSubscription();
    if (!subscription) {
      return;
    }

    const endpoint = subscription.endpoint?.trim();
    if (endpoint) {
      try {
        await fetch("/api/push/subscriptions", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint }),
          keepalive: true,
        });
      } catch {
        // Ignore network/API failure so sign-out and local unsubscribe proceed cleanly
      }
    }

    try {
      await subscription.unsubscribe();
    } catch {
      // Ignore local unsubscribe failure so sign-out is never blocked
    }
  } catch {
    // Never throw from sign-out cleanup chain
  }
}
