"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  BellOff,
  BellRing,
  Check,
  Clock,
  Info,
  Loader2,
  Smartphone,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  DEFAULT_NOTIFICATION_PREFERENCES,
  isValidIanaTimeZone,
  isValidQuietTime,
  type NotificationPreferences,
} from "@/lib/notifications";
import {
  cleanupPushSubscriptionOnSignOut,
  getActivePushSubscription,
  getBrowserPushSupport,
  subscribeCurrentDeviceToPush,
  type BrowserPushSupport,
} from "@/lib/push-client";
import { cn } from "@/lib/utils";

export interface NotificationPreferencesRecord extends NotificationPreferences {
  updatedAt: string | null;
  isConfigured: boolean;
}

interface NotificationPreferencesPayload {
  preferences: NotificationPreferencesRecord;
  pushConfigured: boolean;
  vapidPublicKey: string | null;
}

interface ApiEnvelope<T> {
  ok?: boolean;
  data?: T;
  message?: string;
}

const CURATED_TIMEZONES: ReadonlyArray<{ value: string; label: string }> = [
  { value: "Asia/Hong_Kong", label: "香港 · Asia/Hong_Kong" },
  { value: "Asia/Taipei", label: "台北 · Asia/Taipei" },
  { value: "Asia/Tokyo", label: "東京 · Asia/Tokyo" },
  { value: "Asia/Seoul", label: "首爾 · Asia/Seoul" },
  { value: "Asia/Singapore", label: "新加坡 · Asia/Singapore" },
  { value: "Europe/London", label: "倫敦 · Europe/London" },
  { value: "America/New_York", label: "紐約 · America/New_York" },
  { value: "America/Los_Angeles", label: "洛杉磯 · America/Los_Angeles" },
  { value: "Australia/Sydney", label: "雪梨 · Australia/Sydney" },
  { value: "UTC", label: "協調世界時 · UTC" },
];

type CategoryToggleKey =
  | "notifyItinerary"
  | "notifyExpenses"
  | "notifyMentions"
  | "notifyTasks"
  | "notifyPolls";

const CATEGORY_TOGGLES: ReadonlyArray<{
  key: CategoryToggleKey;
  label: string;
  description: string;
  testId: string;
}> = [
  {
    key: "notifyItinerary",
    label: "行程更新",
    description: "行程項目新增、異動或時間調整",
    testId: "pref-notify-itinerary",
  },
  {
    key: "notifyExpenses",
    label: "共用支出與公數袋",
    description: "新記帳、分帳紀錄與公數現金袋變動",
    testId: "pref-notify-expenses",
  },
  {
    key: "notifyMentions",
    label: "留言 @提及",
    description: "旅伴在行程留言串中提及你",
    testId: "pref-notify-mentions",
  },
  {
    key: "notifyTasks",
    label: "待辦任務指派",
    description: "行前待辦或清單項目指派給你負責",
    testId: "pref-notify-tasks",
  },
  {
    key: "notifyPolls",
    label: "決策投票與排入",
    description: "發起方案投票或投票項目排入行程",
    testId: "pref-notify-polls",
  },
];

function unwrapPreferencesEnvelope(
  raw: unknown,
): { ok: true; data: NotificationPreferencesPayload } | { ok: false; message: string } {
  if (!raw || typeof raw !== "object") {
    return { ok: false, message: "無法解析通知設定回應" };
  }
  const envelope = raw as ApiEnvelope<NotificationPreferencesPayload> &
    Partial<NotificationPreferencesPayload>;

  if (envelope.ok === false) {
    return {
      ok: false,
      message: envelope.message ?? "載入或更新通知設定失敗",
    };
  }

  const candidate = envelope.data ?? envelope;
  if (candidate && candidate.preferences) {
    return {
      ok: true,
      data: {
        preferences: candidate.preferences,
        pushConfigured: Boolean(candidate.pushConfigured),
        vapidPublicKey:
          typeof candidate.vapidPublicKey === "string"
            ? candidate.vapidPublicKey
            : null,
      },
    };
  }

  return { ok: false, message: "通知設定回應格式不完整" };
}

function TactileSwitch({
  checked,
  disabled,
  ariaLabel,
  testId,
  onCheckedChange,
}: {
  checked: boolean;
  disabled?: boolean;
  ariaLabel: string;
  testId?: string;
  onCheckedChange: (next: boolean) => void;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={ariaLabel}
      data-testid={testId}
      disabled={disabled}
      onClick={() => onCheckedChange(!checked)}
      className={cn(
        "inline-flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-end focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface disabled:cursor-not-allowed disabled:opacity-50",
      )}
    >
      <span
        aria-hidden="true"
        className={cn(
          "relative inline-flex h-6 w-11 items-center rounded-md border transition-colors",
          checked
            ? "border-primary bg-primary"
            : "border-input bg-secondary",
        )}
      >
        <span
          className={cn(
            "inline-block h-4 w-4 rounded-sm transition-transform",
            checked
              ? "translate-x-[22px] bg-primary-foreground"
              : "translate-x-[3px] bg-muted-foreground/70",
          )}
        />
      </span>
    </button>
  );
}

export function NotificationPreferencesPanel() {
  const [preferences, setPreferences] = useState<NotificationPreferencesRecord>({
    ...DEFAULT_NOTIFICATION_PREFERENCES,
    updatedAt: null,
    isConfigured: false,
  });
  const [pushConfigured, setPushConfigured] = useState(false);
  const [vapidPublicKey, setVapidPublicKey] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<string | null>(null);
  const [pushFeedback, setPushFeedback] = useState<string | null>(null);

  const [quietStartDraft, setQuietStartDraft] = useState(
    DEFAULT_NOTIFICATION_PREFERENCES.quietStart,
  );
  const [quietEndDraft, setQuietEndDraft] = useState(
    DEFAULT_NOTIFICATION_PREFERENCES.quietEnd,
  );
  const [timezoneDraft, setTimezoneDraft] = useState(
    DEFAULT_NOTIFICATION_PREFERENCES.timezone,
  );

  const [browserSupport, setBrowserSupport] = useState<BrowserPushSupport>({
    supported: false,
    isIosNonStandalone: false,
    isSecureContext: true,
    permission: "default",
  });
  const [hasDeviceSubscription, setHasDeviceSubscription] = useState(false);
  const [detectedDeviceTimeZone, setDetectedDeviceTimeZone] = useState<
    string | null
  >(null);

  const autoSyncedTimezoneRef = useRef(false);

  const patchPreferences = useCallback(
    async (
      patch: Partial<NotificationPreferences>,
      options?: { silent?: boolean; statusLabel?: string },
    ): Promise<NotificationPreferencesRecord | null> => {
      try {
        const response = await fetch("/api/notifications/preferences", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(patch),
        });
        const raw = (await response.json().catch(() => null)) as unknown;
        const parsed = unwrapPreferencesEnvelope(raw);
        if (!response.ok || !parsed.ok) {
          const message = parsed.ok
            ? "更新通知設定失敗，請稍後再試"
            : parsed.message;
          if (!options?.silent) {
            setErrorMessage(message);
            toast.error(message);
          }
          return null;
        }

        const next = parsed.data.preferences;
        setPreferences(next);
        setPushConfigured(parsed.data.pushConfigured);
        setVapidPublicKey(parsed.data.vapidPublicKey);
        setQuietStartDraft(next.quietStart);
        setQuietEndDraft(next.quietEnd);
        setTimezoneDraft(next.timezone);
        setErrorMessage(null);

        if (!options?.silent) {
          const label = options?.statusLabel ?? "已儲存通知設定";
          setSaveStatus(label);
        }
        return next;
      } catch {
        if (!options?.silent) {
          const message = "網路連線異常，未能儲存通知設定";
          setErrorMessage(message);
          toast.error(message);
        }
        return null;
      }
    },
    [],
  );

  useEffect(() => {
    let active = true;

    const support = getBrowserPushSupport();
    setBrowserSupport(support);

    try {
      const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
      if (tz && isValidIanaTimeZone(tz)) {
        setDetectedDeviceTimeZone(tz);
      }
    } catch {
      // Ignore if Intl timeZone detection fails
    }

    async function loadPreferences() {
      setIsLoading(true);
      setErrorMessage(null);
      try {
        const [response, existingSub] = await Promise.all([
          fetch("/api/notifications/preferences", {
            method: "GET",
            cache: "no-store",
          }),
          getActivePushSubscription(),
        ]);
        const raw = (await response.json().catch(() => null)) as unknown;
        if (!active) {
          return;
        }
        setHasDeviceSubscription(Boolean(existingSub));
        const parsed = unwrapPreferencesEnvelope(raw);
        if (!response.ok || !parsed.ok) {
          setErrorMessage(
            parsed.ok ? "無法載入通知設定" : parsed.message,
          );
          return;
        }

        const loaded = parsed.data.preferences;
        setPreferences(loaded);
        setPushConfigured(parsed.data.pushConfigured);
        setVapidPublicKey(parsed.data.vapidPublicKey);
        setQuietStartDraft(loaded.quietStart);
        setQuietEndDraft(loaded.quietEnd);
        setTimezoneDraft(loaded.timezone);

        // Auto-sync device timezone on first open when user has not configured preferences yet
        if (
          !autoSyncedTimezoneRef.current &&
          !loaded.isConfigured &&
          loaded.timezone === "UTC"
        ) {
          autoSyncedTimezoneRef.current = true;
          try {
            const browserTz = Intl.DateTimeFormat().resolvedOptions().timeZone;
            if (
              browserTz &&
              browserTz !== "UTC" &&
              isValidIanaTimeZone(browserTz)
            ) {
              await patchPreferences(
                { timezone: browserTz },
                { silent: true },
              );
            }
          } catch {
            // Keep default UTC if browser timezone detection fails
          }
        }
      } catch {
        if (active) {
          setErrorMessage("無法連線至伺服器載入通知設定");
        }
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    }

    void loadPreferences();

    return () => {
      active = false;
    };
  }, [patchPreferences]);

  const timezoneOptions = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of CURATED_TIMEZONES) {
      map.set(item.value, item.label);
    }
    if (detectedDeviceTimeZone && !map.has(detectedDeviceTimeZone)) {
      map.set(detectedDeviceTimeZone, `裝置時區 · ${detectedDeviceTimeZone}`);
    }
    if (timezoneDraft && !map.has(timezoneDraft)) {
      map.set(timezoneDraft, timezoneDraft);
    }
    return Array.from(map.entries()).map(([value, label]) => ({
      value,
      label,
    }));
  }, [detectedDeviceTimeZone, timezoneDraft]);

  async function handlePushToggle(nextEnabled: boolean) {
    if (savingKey !== null) {
      return;
    }

    setSavingKey("pushEnabled");
    setPushFeedback(null);
    setSaveStatus(null);
    try {
      if (nextEnabled) {
        if (!pushConfigured || !vapidPublicKey) {
          setPushFeedback("目前環境未啟用系統推播（站內通知中心仍正常運作）");
          return;
        }
        const subResult = await subscribeCurrentDeviceToPush(vapidPublicKey);
        setBrowserSupport(getBrowserPushSupport());
        if (!subResult.ok) {
          setPushFeedback(subResult.message);
          toast.error(subResult.message);
          return;
        }
        setHasDeviceSubscription(true);
        const updated = await patchPreferences(
          { pushEnabled: true },
          { statusLabel: "已啟用系統推播" },
        );
        if (updated) {
          toast.success("已開啟此裝置的系統推播");
        }
      } else {
        await cleanupPushSubscriptionOnSignOut();
        setHasDeviceSubscription(false);
        const updated = await patchPreferences(
          { pushEnabled: false },
          { statusLabel: "已關閉系統推播" },
        );
        if (updated) {
          toast.success("已關閉系統推播");
        }
      }
    } finally {
      setSavingKey(null);
    }
  }

  async function handleCategoryToggle(key: CategoryToggleKey, nextValue: boolean) {
    if (savingKey !== null) {
      return;
    }
    setSavingKey(key);
    setSaveStatus(null);
    try {
      await patchPreferences(
        { [key]: nextValue },
        { statusLabel: "已更新通知類別偏好" },
      );
    } finally {
      setSavingKey(null);
    }
  }

  async function handleQuietHoursToggle(nextValue: boolean) {
    if (savingKey !== null) {
      return;
    }
    setSavingKey("quietHoursEnabled");
    setSaveStatus(null);
    try {
      await patchPreferences(
        { quietHoursEnabled: nextValue },
        { statusLabel: nextValue ? "已啟用夜間靜音時段" : "已關閉夜間靜音時段" },
      );
    } finally {
      setSavingKey(null);
    }
  }

  async function handleSaveQuietAndTimezone() {
    if (savingKey !== null) {
      return;
    }

    if (!isValidQuietTime(quietStartDraft) || !isValidQuietTime(quietEndDraft)) {
      const msg = "請輸入有效的 24 小時制靜音時間（HH:MM）";
      setErrorMessage(msg);
      toast.error(msg);
      return;
    }

    if (!isValidIanaTimeZone(timezoneDraft)) {
      const msg = "請選擇有效的時區";
      setErrorMessage(msg);
      toast.error(msg);
      return;
    }

    setSavingKey("quietSchedule");
    setSaveStatus(null);
    try {
      const updated = await patchPreferences(
        {
          quietHoursEnabled: preferences.quietHoursEnabled,
          quietStart: quietStartDraft,
          quietEnd: quietEndDraft,
          timezone: timezoneDraft,
        },
        { statusLabel: "已儲存夜間靜音與時區設定" },
      );
      if (updated) {
        toast.success("已儲存夜間靜音與時區設定");
      }
    } finally {
      setSavingKey(null);
    }
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center gap-2 py-10 text-xs text-muted-foreground">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
        <span>載入通知設定中…</span>
      </div>
    );
  }

  const canInteractPush =
    pushConfigured && browserSupport.supported && Boolean(vapidPublicKey);
  const isDevicePushActive =
    canInteractPush && preferences.pushEnabled && hasDeviceSubscription;

  return (
    <div
      data-testid="notification-preferences-panel"
      className="space-y-4 pb-4"
    >
      {errorMessage ? (
        <div
          role="alert"
          className="rounded-sm border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive"
        >
          {errorMessage}
        </div>
      ) : null}

      {saveStatus ? (
        <div
          role="status"
          data-testid="pref-save-status"
          className="flex items-center gap-1.5 rounded-sm border border-border bg-card px-3 py-2 text-xs text-foreground"
        >
          <Check className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span>{saveStatus}</span>
        </div>
      ) : null}

      {/* Section 1: System Web Push */}
      <section className="space-y-2.5 rounded-md border border-border bg-card p-3.5">
        <div className="flex items-center justify-between gap-3">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
              {isDevicePushActive ? (
                <BellRing className="h-4 w-4 shrink-0" aria-hidden="true" />
              ) : (
                <BellOff className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              )}
              <span>系統推播通知（Web Push）</span>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              即使未開啟 Tabi 分頁，也能在裝置收到重要行程與協作提醒。
            </p>
          </div>
          <TactileSwitch
            checked={isDevicePushActive}
            disabled={!canInteractPush || savingKey !== null}
            ariaLabel="系統推播通知開關"
            testId="push-toggle"
            onCheckedChange={(next) => void handlePushToggle(next)}
          />
        </div>

        {!pushConfigured ? (
          <div
            role="status"
            data-testid="push-unconfigured-notice"
            className="flex items-start gap-2 rounded-sm border border-dashed border-border bg-surface px-3 py-2.5 text-xs leading-relaxed text-muted-foreground"
          >
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>目前環境未啟用系統推播（站內通知中心仍正常運作）</span>
          </div>
        ) : browserSupport.isIosNonStandalone ? (
          <div
            role="status"
            data-testid="push-ios-pwa-notice"
            className="flex items-start gap-2 rounded-sm border border-dashed border-border bg-surface px-3 py-2.5 text-xs leading-relaxed text-muted-foreground"
          >
            <Smartphone
              className="mt-0.5 h-3.5 w-3.5 shrink-0"
              aria-hidden="true"
            />
            <span>
              在 iPhone 上需先透過 Safari 分享選單『加入主畫面』開啟 Tabi，才能接收系統推播
            </span>
          </div>
        ) : !browserSupport.supported ? (
          <div
            role="status"
            data-testid="push-unsupported-notice"
            className="flex items-start gap-2 rounded-sm border border-dashed border-border bg-surface px-3 py-2.5 text-xs leading-relaxed text-muted-foreground"
          >
            <Info className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>
              目前瀏覽器或連線環境不支援系統推播（站內通知中心仍正常運作）
            </span>
          </div>
        ) : (
          <>
            {browserSupport.permission === "denied" ? (
              <div
                role="status"
                data-testid="push-denied-notice"
                className="flex items-start gap-2 rounded-sm border border-dashed border-border bg-surface px-3 py-2 text-xs leading-relaxed text-muted-foreground"
              >
                <Info
                  className="mt-0.5 h-3.5 w-3.5 shrink-0"
                  aria-hidden="true"
                />
                <span>
                  瀏覽器目前已封鎖通知權限，請於網站設定允許通知後重新開啟。
                </span>
              </div>
            ) : null}

            {preferences.pushEnabled && !hasDeviceSubscription ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-dashed border-border bg-surface px-3 py-2">
                <span className="text-xs text-muted-foreground">
                  帳號已開啟推播，但目前裝置尚未完成訂閱。
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid="push-subscribe-device-button"
                  disabled={savingKey !== null}
                  onClick={() => void handlePushToggle(true)}
                  className="min-h-[44px] bg-card px-3 text-xs"
                >
                  為此裝置啟用推播
                </Button>
              </div>
            ) : null}
          </>
        )}

        {pushFeedback ? (
          <p
            role="status"
            data-testid="push-feedback-message"
            className="rounded-sm border border-dashed border-border bg-surface px-3 py-2 text-xs text-muted-foreground"
          >
            {pushFeedback}
          </p>
        ) : null}
      </section>

      {/* Section 2: 5 Category Toggles */}
      <section className="rounded-md border border-border bg-card p-3.5">
        <div className="mb-2 border-b border-dashed border-border pb-2">
          <h3 className="text-sm font-semibold text-foreground">通知項目</h3>
          <p className="text-xs text-muted-foreground">
            選擇你想接收站內通知與推播的協作事件。
          </p>
        </div>

        <div className="divide-y divide-dashed divide-border">
          {CATEGORY_TOGGLES.map((item) => (
            <div
              key={item.key}
              className="flex min-h-[44px] items-center justify-between gap-3 py-2"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium text-foreground">
                  {item.label}
                </p>
                <p className="text-xs text-muted-foreground">
                  {item.description}
                </p>
              </div>
              <TactileSwitch
                checked={preferences[item.key]}
                disabled={savingKey !== null}
                ariaLabel={`${item.label}通知開關`}
                testId={item.testId}
                onCheckedChange={(next) =>
                  void handleCategoryToggle(item.key, next)
                }
              />
            </div>
          ))}
        </div>
      </section>

      {/* Section 3: Quiet Hours (ADR-7) */}
      <section className="space-y-3 rounded-md border border-border bg-card p-3.5">
        <div className="flex items-center justify-between gap-3 border-b border-dashed border-border pb-2.5">
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-1.5 text-sm font-semibold text-foreground">
              <Clock className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>夜間靜音時段</span>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              靜音期間僅保留站內未讀，不發送系統推播
            </p>
          </div>
          <TactileSwitch
            checked={preferences.quietHoursEnabled}
            disabled={savingKey !== null}
            ariaLabel="夜間靜音時段開關"
            testId="quiet-hours-toggle"
            onCheckedChange={(next) => void handleQuietHoursToggle(next)}
          />
        </div>

        <div className="grid grid-cols-2 gap-3">
          <label className="space-y-1">
            <span className="block font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
              開始時間
            </span>
            <input
              type="time"
              aria-label="靜音開始時間"
              data-testid="quiet-start-input"
              value={quietStartDraft}
              onChange={(event) => setQuietStartDraft(event.target.value)}
              disabled={savingKey !== null}
              className="min-h-[44px] w-full rounded-md border border-input bg-surface px-3 py-2 font-mono text-sm tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            />
          </label>
          <label className="space-y-1">
            <span className="block font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
              結束時間
            </span>
            <input
              type="time"
              aria-label="靜音結束時間"
              data-testid="quiet-end-input"
              value={quietEndDraft}
              onChange={(event) => setQuietEndDraft(event.target.value)}
              disabled={savingKey !== null}
              className="min-h-[44px] w-full rounded-md border border-input bg-surface px-3 py-2 font-mono text-sm tabular-nums text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
            />
          </label>
        </div>

        <label className="block space-y-1">
          <span className="block font-mono text-[11px] uppercase tracking-wider text-muted-foreground">
            靜音計算時區（個人／裝置時區）
          </span>
          <select
            aria-label="靜音時區"
            data-testid="timezone-select"
            value={timezoneDraft}
            onChange={(event) => setTimezoneDraft(event.target.value)}
            disabled={savingKey !== null}
            className="min-h-[44px] w-full rounded-md border border-input bg-surface px-3 py-2 font-mono text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          >
            {timezoneOptions.map((tz) => (
              <option key={tz.value} value={tz.value}>
                {tz.label}
              </option>
            ))}
          </select>
        </label>

        <Button
          type="button"
          data-testid="pref-save-button"
          disabled={savingKey !== null}
          onClick={() => void handleSaveQuietAndTimezone()}
          className="min-h-[44px] w-full text-xs font-medium"
        >
          {savingKey === "quietSchedule" ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
          ) : null}
          <span>儲存靜音與時區設定</span>
        </Button>
      </section>
    </div>
  );
}
