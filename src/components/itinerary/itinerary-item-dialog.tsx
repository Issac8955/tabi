"use client";

import { useEffect, useState, type FormEvent } from "react";
import dynamic from "next/dynamic";
import { AlertTriangle, Compass, Eraser, Loader2, MapPin, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import {
  createItineraryItemAction,
  updateItineraryItemAction,
} from "@/actions/itinerary";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { TransitMeta, TransitMode } from "@/db/schema";
import {
  BOOKING_STATUS_META,
  BOOKING_STATUSES,
  CATEGORY_META,
  ITINERARY_CATEGORIES,
  TRANSIT_MODE_META,
  TRANSIT_MODES,
  type BookingStatusValue,
  type ItineraryCategory,
} from "@/lib/constants";
import { addDaysToIsoDate } from "@/lib/date";
import { isValidLocalPhone } from "@/lib/itinerary-ops";
import {
  isValidCoordinates,
  parseCoordinatesFromGoogleMapsUrl,
} from "@/lib/maps";
import { DEFAULT_MAP_CENTER } from "@/lib/route-map";
import type { ItineraryItemRecord } from "@/services/itinerary";
import type { TripDayRecord } from "@/services/trips";

const DynamicCoordinatePicker = dynamic(
  () =>
    import("@/components/itinerary/leaflet-coordinate-picker").then(
      (mod) => mod.LeafletCoordinatePicker,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-[220px] w-full items-center justify-center rounded-md border border-border bg-card font-mono text-xs text-muted-foreground">
        正在載入地圖選點…
      </div>
    ),
  },
);

interface ItineraryItemDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tripId: string;
  tripStartDate: string;
  days: TripDayRecord[];
  defaultTripDayId: string | null;
  defaultIsPlanB?: boolean;
  defaultMapCenter?: { lat: number; lng: number; zoom: number };
  editingItem?: ItineraryItemRecord | null;
  onSaved: () => void;
}

interface ItemFormState {
  assignment: string; // "wishlist" or tripDayId
  spanEndDayId: string; // "single" or tripDayId
  bookingStatus: BookingStatusValue;
  isPlanB: boolean;
  isTimeLocked: boolean;
  category: ItineraryCategory;
  title: string;
  startTime: string;
  endTime: string;
  locationName: string;
  address: string;
  localName: string;
  localAddress: string;
  localPhone: string;
  mapUrl: string;
  lat: string;
  lng: string;
  notes: string;
  includeTransitMeta: boolean;
  transitMode: TransitMode;
  transitLineName: string;
  transitPlatformOrGate: string;
  transitDurationMinutes: string;
  transitFareAmount: string;
  transitFareCurrency: string;
  transitContactNote: string;
}

function buildInitialState(
  defaultTripDayId: string | null,
  defaultIsPlanB: boolean,
  editingItem?: ItineraryItemRecord | null,
): ItemFormState {
  if (editingItem) {
    const tm = editingItem.transitMeta;
    return {
      assignment:
        editingItem.status === "wishlist" || !editingItem.tripDayId
          ? "wishlist"
          : editingItem.tripDayId,
      spanEndDayId: editingItem.spanEndDayId ?? "single",
      bookingStatus: editingItem.bookingStatus ?? "unbooked",
      isPlanB: Boolean(editingItem.isPlanB),
      isTimeLocked: Boolean(editingItem.isTimeLocked),
      category: editingItem.category,
      title: editingItem.title,
      startTime: editingItem.startTime ?? "",
      endTime: editingItem.endTime ?? "",
      locationName: editingItem.locationName ?? "",
      address: editingItem.address ?? "",
      localName: editingItem.localName ?? "",
      localAddress: editingItem.localAddress ?? "",
      localPhone: editingItem.localPhone ?? "",
      mapUrl: editingItem.mapUrl ?? "",
      lat: editingItem.lat !== null ? String(editingItem.lat) : "",
      lng: editingItem.lng !== null ? String(editingItem.lng) : "",
      notes: editingItem.notes ?? "",
      includeTransitMeta: Boolean(tm),
      transitMode: tm?.mode ?? "rail",
      transitLineName: tm?.lineName ?? "",
      transitPlatformOrGate: tm?.platformOrGate ?? "",
      transitDurationMinutes:
        tm?.durationMinutes !== null && tm?.durationMinutes !== undefined
          ? String(tm.durationMinutes)
          : "",
      transitFareAmount:
        tm?.fareAmount !== null && tm?.fareAmount !== undefined
          ? String(tm.fareAmount)
          : "",
      transitFareCurrency: tm?.fareCurrency ?? "",
      transitContactNote: tm?.contactNote ?? "",
    };
  }

  return {
    assignment: defaultTripDayId ?? "wishlist",
    spanEndDayId: "single",
    bookingStatus: "unbooked",
    isPlanB: Boolean(defaultTripDayId && defaultIsPlanB),
    isTimeLocked: false,
    category: "attraction",
    title: "",
    startTime: "",
    endTime: "",
    locationName: "",
    address: "",
    localName: "",
    localAddress: "",
    localPhone: "",
    mapUrl: "",
    lat: "",
    lng: "",
    notes: "",
    includeTransitMeta: false,
    transitMode: "rail",
    transitLineName: "",
    transitPlatformOrGate: "",
    transitDurationMinutes: "",
    transitFareAmount: "",
    transitFareCurrency: "",
    transitContactNote: "",
  };
}

export function ItineraryItemDialog({
  open,
  onOpenChange,
  tripId,
  tripStartDate,
  days,
  defaultTripDayId,
  defaultIsPlanB = false,
  defaultMapCenter = DEFAULT_MAP_CENTER,
  editingItem = null,
  onSaved,
}: ItineraryItemDialogProps) {
  const [form, setForm] = useState<ItemFormState>(() =>
    buildInitialState(defaultTripDayId, defaultIsPlanB, editingItem),
  );
  const [currentVersion, setCurrentVersion] = useState<number | undefined>(
    editingItem?.version,
  );
  const [conflictLatest, setConflictLatest] =
    useState<ItineraryItemRecord | null>(null);
  const [showMapPicker, setShowMapPicker] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setErrorMessage(null);
      setConflictLatest(null);
      setShowMapPicker(false);
      setCurrentVersion(editingItem?.version);
      setForm(buildInitialState(defaultTripDayId, defaultIsPlanB, editingItem));
    }
  }, [open, defaultTripDayId, defaultIsPlanB, editingItem]);

  const isEdit = Boolean(editingItem);
  const isWishlist = form.assignment === "wishlist";
  const selectedStartDay = isWishlist
    ? null
    : (days.find((d) => d.id === form.assignment) ?? null);
  const validSpanEndDays = selectedStartDay
    ? days.filter((d) => d.dayNumber > selectedStartDay.dayNumber)
    : [];
  const effectiveSpanEndDayId =
    !isWishlist &&
    !form.isPlanB &&
    form.spanEndDayId !== "single" &&
    validSpanEndDays.some((d) => d.id === form.spanEndDayId)
      ? form.spanEndDayId
      : null;

  const trimmedLat = form.lat.trim();
  const trimmedLng = form.lng.trim();
  const parsedLat = trimmedLat.length > 0 ? Number(trimmedLat) : null;
  const parsedLng = trimmedLng.length > 0 ? Number(trimmedLng) : null;
  const pickerCoordsValid = isValidCoordinates(parsedLat, parsedLng);

  function handleExtractFromUrl() {
    const coords = parseCoordinatesFromGoogleMapsUrl(form.mapUrl);
    if (!coords) {
      toast.error(
        "未能從連結擷取座標（僅支援含經緯度之完整 Google Maps / OSM 網址；短網址請改用地圖點選）",
      );
      return;
    }

    setForm((prev) => ({
      ...prev,
      lat: String(coords.lat),
      lng: String(coords.lng),
    }));
    toast.success("已從地圖連結擷取座標");
  }

  function handleClearCoordinates() {
    setForm((prev) => ({
      ...prev,
      lat: "",
      lng: "",
    }));
  }

  async function submitForm(expectedVersionOverride?: number) {
    setErrorMessage(null);

    if ((trimmedLat.length > 0) !== (trimmedLng.length > 0)) {
      const msg = "緯度與經度必須同時填寫或同時留空";
      setErrorMessage(msg);
      toast.error(msg);
      return;
    }

    if (
      trimmedLat.length > 0 &&
      !isValidCoordinates(Number(trimmedLat), Number(trimmedLng))
    ) {
      const msg = "請輸入有效的經緯度（緯度 -90 至 90、經度 -180 至 180）";
      setErrorMessage(msg);
      toast.error(msg);
      return;
    }

    const trimmedPhone = form.localPhone.trim();
    if (trimmedPhone.length > 0 && !isValidLocalPhone(trimmedPhone)) {
      const msg = "當地電話僅允許數字、+、-、空白與括號（須含至少 3 位數字）";
      setErrorMessage(msg);
      toast.error(msg);
      return;
    }

    let builtTransitMeta: TransitMeta | null = null;
    if (
      form.includeTransitMeta ||
      form.transitLineName.trim().length > 0 ||
      form.transitPlatformOrGate.trim().length > 0 ||
      form.transitDurationMinutes.trim().length > 0 ||
      form.transitFareAmount.trim().length > 0 ||
      form.transitContactNote.trim().length > 0
    ) {
      const durStr = form.transitDurationMinutes.trim();
      const durNum = durStr.length > 0 ? Number(durStr) : null;
      if (
        durNum !== null &&
        (!Number.isInteger(durNum) || durNum < 1 || durNum > 10080)
      ) {
        const msg = "車程分鐘數須為 1 至 10080 的整數";
        setErrorMessage(msg);
        toast.error(msg);
        return;
      }

      const fareStr = form.transitFareAmount.trim();
      const fareNum = fareStr.length > 0 ? Number(fareStr) : null;
      if (fareNum !== null && (!Number.isFinite(fareNum) || fareNum < 0)) {
        const msg = "票價／費用須為非負數字";
        setErrorMessage(msg);
        toast.error(msg);
        return;
      }

      const fareCur = form.transitFareCurrency.trim().toUpperCase();
      if (fareCur.length > 0 && !/^[A-Z]{3}$/.test(fareCur)) {
        const msg = "交通費用幣別須為 3 碼大寫英文字母（例如 JPY）";
        setErrorMessage(msg);
        toast.error(msg);
        return;
      }

      builtTransitMeta = {
        mode: form.transitMode,
        lineName: form.transitLineName.trim() || null,
        platformOrGate: form.transitPlatformOrGate.trim() || null,
        durationMinutes: durNum,
        fareAmount: fareNum,
        fareCurrency: fareCur || null,
        contactNote: form.transitContactNote.trim() || null,
      };
    }

    setIsSubmitting(true);

    const payload = {
      tripDayId: isWishlist ? null : form.assignment,
      spanEndDayId: effectiveSpanEndDayId,
      status: isWishlist ? ("wishlist" as const) : ("scheduled" as const),
      bookingStatus: form.bookingStatus,
      isPlanB: !isWishlist && effectiveSpanEndDayId === null ? form.isPlanB : false,
      isTimeLocked: !isWishlist ? form.isTimeLocked : false,
      category: form.category,
      title: form.title,
      startTime: form.startTime || null,
      endTime: form.endTime || null,
      locationName: form.locationName || null,
      address: form.address || null,
      localName: form.localName || null,
      localAddress: form.localAddress || null,
      localPhone: trimmedPhone.length > 0 ? trimmedPhone : null,
      mapUrl: form.mapUrl || null,
      lat: trimmedLat.length > 0 ? Number(trimmedLat) : null,
      lng: trimmedLng.length > 0 ? Number(trimmedLng) : null,
      transitMeta: builtTransitMeta,
      notes: form.notes || null,
      ...(editingItem
        ? { expectedVersion: expectedVersionOverride ?? currentVersion }
        : {}),
    };

    try {
      const result = editingItem
        ? await updateItineraryItemAction(tripId, editingItem.id, payload)
        : await createItineraryItemAction(tripId, payload);

      if (!result.ok) {
        if (
          result.code === "CONFLICT" &&
          result.details &&
          typeof result.details === "object" &&
          "latest" in result.details
        ) {
          const latest = (result.details as { latest: ItineraryItemRecord })
            .latest;
          setConflictLatest(latest);
          setErrorMessage(result.message);
          toast.error(result.message);
          return;
        }
        setErrorMessage(result.message);
        toast.error(result.message);
        return;
      }

      setConflictLatest(null);
      toast.success(isEdit ? "已更新行程項目" : "已新增行程項目");
      onOpenChange(false);
      onSaved();
    } catch {
      const message = "儲存行程項目時發生異常，請稍後再試。";
      setErrorMessage(message);
      toast.error(message);
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    await submitForm();
  }

  function handleLoadLatestVersion() {
    if (!conflictLatest) return;
    setForm(
      buildInitialState(
        conflictLatest.tripDayId,
        Boolean(conflictLatest.isPlanB),
        conflictLatest,
      ),
    );
    setCurrentVersion(conflictLatest.version);
    setConflictLatest(null);
    setErrorMessage(null);
    toast.success("已載入旅伴最新儲存的行程項目內容");
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{isEdit ? "編輯行程項目" : "新增行程項目"}</DialogTitle>
          <DialogDescription>
            設定分類印章、排程天數（或先存入靈感清單）及地點導航資訊。
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {conflictLatest ? (
            <div
              role="alert"
              data-testid="item-conflict-banner"
              style={{
                borderColor: "color-mix(in srgb, var(--stamp-attraction) 45%, transparent)",
                backgroundColor: "color-mix(in srgb, var(--stamp-attraction) 10%, transparent)",
              }}
              className="space-y-2.5 rounded-sm border p-3.5 text-xs"
            >
              <div className="flex items-start gap-2">
                <AlertTriangle
                  className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--stamp-attraction)]"
                  aria-hidden="true"
                />
                <div className="space-y-1">
                  <p className="font-semibold text-foreground">
                    另一位旅伴剛更新了此項目（最新版：{conflictLatest.title}
                    {conflictLatest.startTime ? ` · ${conflictLatest.startTime}` : ""}）
                  </p>
                  <p className="text-muted-foreground">
                    你尚未儲存的草稿內容已完整保留，請選擇檢視最新版或仍以你的修改覆蓋：
                  </p>
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={isSubmitting}
                  onClick={handleLoadLatestVersion}
                  className="h-8 bg-surface text-xs"
                >
                  <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>檢視並載入最新版</span>
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={isSubmitting}
                  onClick={() => void submitForm(conflictLatest.version)}
                  className="h-8 text-xs"
                >
                  <span>仍以我的修改覆蓋</span>
                </Button>
              </div>
            </div>
          ) : null}

          {errorMessage && !conflictLatest ? (
            <div
              role="alert"
              className="rounded-sm border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive"
            >
              {errorMessage}
            </div>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="item-category">分類印章</Label>
              <Select
                disabled={isSubmitting}
                value={form.category}
                onValueChange={(value) => {
                  const nextCat = value as ItineraryCategory;
                  setForm({
                    ...form,
                    category: nextCat,
                    includeTransitMeta:
                      form.includeTransitMeta ||
                      nextCat === "transit" ||
                      nextCat === "flight",
                    transitMode:
                      nextCat === "flight" && !form.includeTransitMeta
                        ? "flight"
                        : form.transitMode,
                  });
                }}
              >
                <SelectTrigger id="item-category">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ITINERARY_CATEGORIES.map((category) => (
                    <SelectItem key={category} value={category}>
                      {CATEGORY_META[category].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="item-assignment">排程歸屬</Label>
              <Select
                disabled={isSubmitting}
                value={form.assignment}
                onValueChange={(assignment) => {
                  const nextIsWishlist = assignment === "wishlist";
                  const nextStartDay = nextIsWishlist
                    ? null
                    : (days.find((d) => d.id === assignment) ?? null);
                  const nextSpanStillValid =
                    !nextIsWishlist &&
                    nextStartDay &&
                    form.spanEndDayId !== "single" &&
                    days.some(
                      (d) =>
                        d.id === form.spanEndDayId &&
                        d.dayNumber > nextStartDay.dayNumber,
                    );
                  setForm({
                    ...form,
                    assignment,
                    isPlanB: nextIsWishlist ? false : form.isPlanB,
                    spanEndDayId: nextSpanStillValid
                      ? form.spanEndDayId
                      : "single",
                  });
                }}
              >
                <SelectTrigger id="item-assignment">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="wishlist">靈感清單（尚未排日）</SelectItem>
                  {days.map((day) => {
                    const calDate = addDaysToIsoDate(
                      tripStartDate,
                      day.dayNumber - 1,
                    );
                    return (
                      <SelectItem key={day.id} value={day.id}>
                        DAY {String(day.dayNumber).padStart(2, "0")}（{calDate}）
                      </SelectItem>
                    );
                  })}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="item-booking-status">預訂狀態印章</Label>
              <Select
                disabled={isSubmitting}
                value={form.bookingStatus}
                onValueChange={(value) =>
                  setForm({
                    ...form,
                    bookingStatus: value as BookingStatusValue,
                  })
                }
              >
                <SelectTrigger id="item-booking-status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {BOOKING_STATUSES.map((status) => (
                    <SelectItem key={status} value={status}>
                      {BOOKING_STATUS_META[status].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            {!isWishlist && validSpanEndDays.length > 0 ? (
              <div className="space-y-1.5">
                <Label htmlFor="item-span-end-day">跨日住宿／過夜航班</Label>
                <Select
                  disabled={isSubmitting || form.isPlanB}
                  value={effectiveSpanEndDayId ?? "single"}
                  onValueChange={(value) =>
                    setForm({
                      ...form,
                      spanEndDayId: value,
                      isPlanB: value !== "single" ? false : form.isPlanB,
                    })
                  }
                >
                  <SelectTrigger id="item-span-end-day">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="single">僅當日（單日行程）</SelectItem>
                    {validSpanEndDays.map((day) => {
                      const calDate = addDaysToIsoDate(
                        tripStartDate,
                        day.dayNumber - 1,
                      );
                      return (
                        <SelectItem key={day.id} value={day.id}>
                          跨日至 DAY {String(day.dayNumber).padStart(2, "0")}（
                          {calDate}）
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
              </div>
            ) : null}
          </div>

          {!isWishlist && effectiveSpanEndDayId === null ? (
            <div className="space-y-2">
              <label className="flex items-center gap-2 rounded-sm border border-border bg-card px-3 py-2 text-xs text-foreground">
                <input
                  id="item-is-plan-b"
                  type="checkbox"
                  checked={form.isPlanB}
                  disabled={isSubmitting}
                  onChange={(e) =>
                    setForm({
                      ...form,
                      isPlanB: e.target.checked,
                      spanEndDayId: e.target.checked ? "single" : form.spanEndDayId,
                    })
                  }
                  className="h-3.5 w-3.5 rounded border-border accent-foreground"
                />
                <span>放入當日 Plan B 備案抽屜（不計入主路線與時間重疊）</span>
              </label>

              {!form.isPlanB ? (
                <label className="flex items-center gap-2 rounded-sm border border-border bg-card px-3 py-2 text-xs text-foreground">
                  <input
                    id="item-is-time-locked"
                    data-testid="item-is-time-locked-checkbox"
                    type="checkbox"
                    checked={form.isTimeLocked}
                    disabled={isSubmitting}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        isTimeLocked: e.target.checked,
                      })
                    }
                    className="h-3.5 w-3.5 rounded border-border accent-foreground"
                  />
                  <span>時間鎖定（延誤順延時跳過此預約／班次，保持原時間）</span>
                </label>
              ) : null}
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="item-title">項目名稱</Label>
            <Input
              id="item-title"
              type="text"
              placeholder="例如：淺草寺參拜／成田特快 N'EX"
              maxLength={120}
              required
              disabled={isSubmitting}
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
            />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="item-start-time">開始時間</Label>
              <Input
                id="item-start-time"
                type="time"
                disabled={isSubmitting}
                className="font-mono tabular-nums"
                value={form.startTime}
                onChange={(e) =>
                  setForm({ ...form, startTime: e.target.value })
                }
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="item-end-time">結束時間</Label>
              <Input
                id="item-end-time"
                type="time"
                disabled={isSubmitting}
                className="font-mono tabular-nums"
                value={form.endTime}
                onChange={(e) => setForm({ ...form, endTime: e.target.value })}
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="item-location-name">地點名稱</Label>
            <Input
              id="item-location-name"
              type="text"
              placeholder="例如：淺草寺雷門"
              maxLength={120}
              disabled={isSubmitting}
              value={form.locationName}
              onChange={(e) =>
                setForm({ ...form, locationName: e.target.value })
              }
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="item-address">地址（中文／英文）</Label>
            <Input
              id="item-address"
              type="text"
              placeholder="例如：2-3-1 Asakusa, Taito City, Tokyo"
              maxLength={255}
              disabled={isSubmitting}
              value={form.address}
              onChange={(e) => setForm({ ...form, address: e.target.value })}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="item-local-name">
                當地語言名稱（問路全屏卡主標）
              </Label>
              <Input
                id="item-local-name"
                type="text"
                placeholder="例如：浅草寺 雷門／ホテル名"
                maxLength={120}
                disabled={isSubmitting}
                value={form.localName}
                onChange={(e) =>
                  setForm({ ...form, localName: e.target.value })
                }
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="item-local-phone">
                當地聯絡電話（可一鍵撥號）
              </Label>
              <Input
                id="item-local-phone"
                type="tel"
                inputMode="tel"
                placeholder="例如：+81-3-1234-5678"
                maxLength={32}
                disabled={isSubmitting}
                className="font-mono tabular-nums"
                value={form.localPhone}
                onChange={(e) =>
                  setForm({ ...form, localPhone: e.target.value })
                }
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="item-local-address">
              當地語言地址（向司機／店員出示用）
            </Label>
            <Input
              id="item-local-address"
              type="text"
              placeholder="例如：東京都台東区浅草2-3-1"
              maxLength={255}
              disabled={isSubmitting}
              value={form.localAddress}
              onChange={(e) =>
                setForm({ ...form, localAddress: e.target.value })
              }
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="item-map-url">Google Maps 連結（http / https）</Label>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Input
                id="item-map-url"
                type="url"
                placeholder="https://maps.google.com/?q=..."
                maxLength={2048}
                disabled={isSubmitting}
                value={form.mapUrl}
                onChange={(e) => setForm({ ...form, mapUrl: e.target.value })}
              />
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isSubmitting || form.mapUrl.trim().length === 0}
                onClick={handleExtractFromUrl}
                className="shrink-0 bg-card text-xs"
              >
                <Compass className="h-3.5 w-3.5" aria-hidden="true" />
                <span>從連結擷取座標</span>
              </Button>
            </div>
          </div>

          <div className="space-y-2.5 rounded-md border border-border bg-card p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-xs font-semibold tracking-wider text-foreground uppercase">
                地圖座標（路線地圖用）
              </span>
              <div className="flex flex-wrap items-center gap-1.5">
                <Button
                  type="button"
                  variant={showMapPicker ? "default" : "outline"}
                  size="sm"
                  disabled={isSubmitting}
                  onClick={() => setShowMapPicker((prev) => !prev)}
                  className="h-7 px-2.5 text-xs"
                >
                  <MapPin className="h-3 w-3" aria-hidden="true" />
                  <span>{showMapPicker ? "收起地圖選點" : "地圖點選定位"}</span>
                </Button>
                {trimmedLat.length > 0 || trimmedLng.length > 0 ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    disabled={isSubmitting}
                    onClick={handleClearCoordinates}
                    className="h-7 px-2 text-xs text-muted-foreground"
                  >
                    <Eraser className="h-3 w-3" aria-hidden="true" />
                    <span>清除</span>
                  </Button>
                ) : null}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="item-lat" className="text-xs">
                  緯度（Lat）
                </Label>
                <Input
                  id="item-lat"
                  type="number"
                  step="any"
                  min={-90}
                  max={90}
                  placeholder="35.714765"
                  disabled={isSubmitting}
                  className="bg-surface font-mono text-xs tabular-nums"
                  value={form.lat}
                  onChange={(e) => setForm({ ...form, lat: e.target.value })}
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="item-lng" className="text-xs">
                  經度（Lng）
                </Label>
                <Input
                  id="item-lng"
                  type="number"
                  step="any"
                  min={-180}
                  max={180}
                  placeholder="139.796655"
                  disabled={isSubmitting}
                  className="bg-surface font-mono text-xs tabular-nums"
                  value={form.lng}
                  onChange={(e) => setForm({ ...form, lng: e.target.value })}
                />
              </div>
            </div>

            {showMapPicker ? (
              <div className="space-y-1.5">
                <p className="text-[11px] text-muted-foreground">
                  點擊下方 OpenStreetMap 地圖任意位置即可填入經緯度。
                </p>
                <DynamicCoordinatePicker
                  lat={pickerCoordsValid ? parsedLat : null}
                  lng={pickerCoordsValid ? parsedLng : null}
                  defaultCenter={defaultMapCenter}
                  onChange={({ lat, lng }) =>
                    setForm((prev) => ({
                      ...prev,
                      lat: String(lat),
                      lng: String(lng),
                    }))
                  }
                />
              </div>
            ) : null}
          </div>

          <div className="space-y-2.5 rounded-md border border-border bg-card p-3">
            <label className="flex items-center justify-between gap-2 text-xs font-semibold text-foreground">
              <span className="font-mono uppercase tracking-wider">
                交通銜接卡（車次／月台／車費）
              </span>
              <input
                id="item-include-transit-meta"
                type="checkbox"
                checked={form.includeTransitMeta}
                disabled={isSubmitting}
                onChange={(e) =>
                  setForm({ ...form, includeTransitMeta: e.target.checked })
                }
                className="h-3.5 w-3.5 rounded border-border accent-foreground"
              />
            </label>

            {form.includeTransitMeta ? (
              <div className="space-y-3 pt-1">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1">
                    <Label htmlFor="item-transit-mode" className="text-xs">
                      交通方式
                    </Label>
                    <Select
                      disabled={isSubmitting}
                      value={form.transitMode}
                      onValueChange={(value) =>
                        setForm({ ...form, transitMode: value as TransitMode })
                      }
                    >
                      <SelectTrigger id="item-transit-mode" className="bg-surface">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {TRANSIT_MODES.map((mode) => (
                          <SelectItem key={mode} value={mode}>
                            {TRANSIT_MODE_META[mode].label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="item-transit-line" className="text-xs">
                      路線／車次／班號
                    </Label>
                    <Input
                      id="item-transit-line"
                      placeholder="例如：JR 快速 Airport 102"
                      maxLength={80}
                      disabled={isSubmitting}
                      className="bg-surface"
                      value={form.transitLineName}
                      onChange={(e) =>
                        setForm({ ...form, transitLineName: e.target.value })
                      }
                    />
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="space-y-1">
                    <Label htmlFor="item-transit-platform" className="text-xs">
                      月台／閘口
                    </Label>
                    <Input
                      id="item-transit-platform"
                      placeholder="4號月台"
                      maxLength={40}
                      disabled={isSubmitting}
                      className="bg-surface font-mono text-xs"
                      value={form.transitPlatformOrGate}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          transitPlatformOrGate: e.target.value,
                        })
                      }
                    />
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="item-transit-duration" className="text-xs">
                      車程（分）
                    </Label>
                    <Input
                      id="item-transit-duration"
                      type="number"
                      min={1}
                      max={10080}
                      placeholder="37"
                      disabled={isSubmitting}
                      className="bg-surface font-mono text-xs tabular-nums"
                      value={form.transitDurationMinutes}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          transitDurationMinutes: e.target.value,
                        })
                      }
                    />
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="item-transit-fare" className="text-xs">
                      車費／包車費
                    </Label>
                    <Input
                      id="item-transit-fare"
                      type="number"
                      step="any"
                      min={0}
                      placeholder="1150"
                      disabled={isSubmitting}
                      className="bg-surface font-mono text-xs tabular-nums"
                      value={form.transitFareAmount}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          transitFareAmount: e.target.value,
                        })
                      }
                    />
                  </div>

                  <div className="space-y-1">
                    <Label htmlFor="item-transit-currency" className="text-xs">
                      幣別
                    </Label>
                    <Input
                      id="item-transit-currency"
                      placeholder="JPY"
                      maxLength={3}
                      disabled={isSubmitting}
                      className="bg-surface font-mono text-xs uppercase"
                      value={form.transitFareCurrency}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          transitFareCurrency: e.target.value.toUpperCase(),
                        })
                      }
                    />
                  </div>
                </div>

                <div className="space-y-1">
                  <Label htmlFor="item-transit-contact" className="text-xs">
                    接駁／包車聯絡備註
                  </Label>
                  <Input
                    id="item-transit-contact"
                    placeholder="例如：司機舉牌出口 B、指定席 3 車 5A"
                    maxLength={200}
                    disabled={isSubmitting}
                    className="bg-surface"
                    value={form.transitContactNote}
                    onChange={(e) =>
                      setForm({ ...form, transitContactNote: e.target.value })
                    }
                  />
                </div>
              </div>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="item-notes">備註</Label>
            <Textarea
              id="item-notes"
              placeholder="訂位編號、乘車月台或提醒事項"
              maxLength={2000}
              disabled={isSubmitting}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting}
              onClick={() => onOpenChange(false)}
            >
              取消
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : null}
              <span>{isEdit ? "儲存修改" : "加入行程"}</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
