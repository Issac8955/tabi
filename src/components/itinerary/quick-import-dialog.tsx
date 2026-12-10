"use client";

import { useEffect, useState } from "react";
import { AlertCircle, CloudOff, Link2, ListPlus, Loader2, Sparkles, Trash2 } from "lucide-react";
import { toast } from "sonner";
import {
  batchCreateItineraryItemsAction,
  createItineraryItemAction,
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { useOnlineStatus } from "@/hooks/use-online-status";
import {
  CATEGORY_META,
  ITINERARY_CATEGORIES,
  type ItineraryCategory,
} from "@/lib/constants";
import { addDaysToIsoDate } from "@/lib/date";
import { parsePlainTextItineraryLines } from "@/lib/import-parser";
import { isValidCoordinates } from "@/lib/maps";
import { MAX_BATCH_IMPORT_ITEMS } from "@/lib/validations/itinerary";
import type { ResolveGoogleMapsUrlResult } from "@/services/import";
import type { TripDayRecord } from "@/services/trips";

interface QuickImportDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tripId: string;
  tripStartDate: string;
  day: TripDayRecord | null;
  onImported: () => void;
}

interface BatchDraftRow {
  key: string;
  title: string;
  category: ItineraryCategory;
  startTime: string;
  endTime: string;
}

export function QuickImportDialog({
  open,
  onOpenChange,
  tripId,
  tripStartDate,
  day,
  onImported,
}: QuickImportDialogProps) {
  const isOnline = useOnlineStatus();
  const [activeTab, setActiveTab] = useState<"url" | "batch">("url");

  // Google Maps URL state
  const [mapUrlInput, setMapUrlInput] = useState("");
  const [isResolvingUrl, setIsResolvingUrl] = useState(false);
  const [urlNotice, setUrlNotice] = useState<string | null>(null);
  const [urlTitle, setUrlTitle] = useState("");
  const [urlCategory, setUrlCategory] =
    useState<ItineraryCategory>("attraction");
  const [urlStartTime, setUrlStartTime] = useState("");
  const [urlEndTime, setUrlEndTime] = useState("");
  const [urlLat, setUrlLat] = useState("");
  const [urlLng, setUrlLng] = useState("");
  const [urlResolvedHref, setUrlResolvedHref] = useState("");
  const [isSavingSingle, setIsSavingSingle] = useState(false);

  // Batch plain text state
  const [batchText, setBatchText] = useState("");
  const [draftRows, setDraftRows] = useState<BatchDraftRow[]>([]);
  const [exceedsLimit, setExceedsLimit] = useState(false);
  const [isSavingBatch, setIsSavingBatch] = useState(false);

  useEffect(() => {
    if (open) {
      setUrlNotice(null);
      setMapUrlInput("");
      setUrlTitle("");
      setUrlCategory("attraction");
      setUrlStartTime("");
      setUrlEndTime("");
      setUrlLat("");
      setUrlLng("");
      setUrlResolvedHref("");
      setBatchText("");
      setDraftRows([]);
      setExceedsLimit(false);
    }
  }, [open]);

  if (!day) {
    return null;
  }

  const calendarDate = addDaysToIsoDate(tripStartDate, day.dayNumber - 1);

  async function handleResolveMapUrl() {
    if (!isOnline) {
      setUrlNotice("離線模式（暫無即時短網址解析服務，請於恢復連線後使用或改為手動輸入座標）");
      return;
    }

    const trimmed = mapUrlInput.trim();
    if (!trimmed) {
      toast.error("請先貼上 Google Maps 分享網址");
      return;
    }

    setIsResolvingUrl(true);
    setUrlNotice(null);
    try {
      const response = await fetch(
        `/api/trips/${tripId}/import/resolve-map-url`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ url: trimmed }),
        },
      );

      const json = (await response.json()) as
        | { ok: true; data: ResolveGoogleMapsUrlResult }
        | { ok: false; message: string };

      if (!response.ok || !json.ok) {
        const msg = !json.ok ? json.message : "解析地圖連結失敗";
        setUrlNotice(msg);
        toast.error(msg);
        return;
      }

      const result = json.data;
      setUrlResolvedHref(result.resolvedUrl);
      if (result.placeName && !urlTitle.trim()) {
        setUrlTitle(result.placeName);
      }

      if (result.resolved) {
        setUrlLat(String(result.lat));
        setUrlLng(String(result.lng));
        toast.success("已擷取地點座標");
      } else {
        setUrlNotice(result.message);
      }
    } catch {
      const msg = "解析地圖連結時發生網路異常，請改貼含經緯度的完整網址或手動輸入座標。";
      setUrlNotice(msg);
      toast.error(msg);
    } finally {
      setIsResolvingUrl(false);
    }
  }

  async function handleSaveSingleFromUrl() {
    if (!day) return;
    if (!urlTitle.trim()) {
      toast.error("請輸入行程名稱");
      return;
    }

    const trimmedLat = urlLat.trim();
    const trimmedLng = urlLng.trim();
    if ((trimmedLat.length > 0) !== (trimmedLng.length > 0)) {
      toast.error("緯度與經度必須同時填寫或同時留空");
      return;
    }

    const parsedLat = trimmedLat.length > 0 ? Number(trimmedLat) : null;
    const parsedLng = trimmedLng.length > 0 ? Number(trimmedLng) : null;
    if (
      parsedLat !== null &&
      parsedLng !== null &&
      !isValidCoordinates(parsedLat, parsedLng)
    ) {
      toast.error("經緯度數值無效");
      return;
    }

    setIsSavingSingle(true);
    try {
      const result = await createItineraryItemAction(tripId, {
        tripDayId: day.id,
        spanEndDayId: null,
        status: "scheduled",
        bookingStatus: "unbooked",
        isPlanB: false,
        category: urlCategory,
        title: urlTitle.trim(),
        startTime: urlStartTime.trim() || null,
        endTime: urlEndTime.trim() || null,
        locationName: urlTitle.trim(),
        mapUrl: urlResolvedHref || mapUrlInput.trim() || null,
        lat: parsedLat,
        lng: parsedLng,
      });

      if (!result.ok) {
        toast.error(result.message);
        return;
      }

      toast.success(`已將「${result.data.item.title}」加入 DAY ${String(day.dayNumber).padStart(2, "0")}`);
      onOpenChange(false);
      onImported();
    } catch {
      toast.error("儲存行程項目時發生異常，請稍後再試。");
    } finally {
      setIsSavingSingle(false);
    }
  }

  function handleParseBatchText(nextText: string) {
    setBatchText(nextText);
    const parsed = parsePlainTextItineraryLines(nextText);
    setExceedsLimit(parsed.exceedsLimit);
    setDraftRows(
      parsed.items.map((item, idx) => ({
        key: `draft-${idx}-${item.title.slice(0, 12)}`,
        title: item.title,
        category: item.category,
        startTime: item.startTime ?? "",
        endTime: item.endTime ?? "",
      })),
    );
  }

  async function handleSubmitBatch() {
    if (!day || draftRows.length === 0) {
      toast.error("請先輸入至少一行行程文字並確認預覽");
      return;
    }

    setIsSavingBatch(true);
    try {
      const result = await batchCreateItineraryItemsAction(tripId, {
        tripDayId: day.id,
        items: draftRows.map((row) => ({
          title: row.title,
          category: row.category,
          startTime: row.startTime || null,
          endTime: row.endTime || null,
        })),
      });

      if (!result.ok) {
        toast.error(result.message);
        return;
      }

      toast.success(
        `已批次匯入 ${result.data.items.length} 筆行程至 DAY ${String(day.dayNumber).padStart(2, "0")}`,
      );
      onOpenChange(false);
      onImported();
    } catch {
      toast.error("批次匯入時發生異常，請稍後再試。");
    } finally {
      setIsSavingBatch(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="quick-import-dialog"
        className="max-h-[90vh] max-w-xl overflow-y-auto"
      >
        <DialogHeader>
          <DialogTitle>
            快速匯入行程 · DAY {String(day.dayNumber).padStart(2, "0")}
          </DialogTitle>
          <DialogDescription>
            {calendarDate} · 支援解析 Google Maps 分享短網址或純文字條列批次建檔。
          </DialogDescription>
        </DialogHeader>

        <Tabs
          value={activeTab}
          onValueChange={(value) => setActiveTab(value as "url" | "batch")}
        >
          <TabsList className="grid w-full grid-cols-2">
            <TabsTrigger value="url" className="gap-1.5 text-xs">
              <Link2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Google Maps 網址</span>
            </TabsTrigger>
            <TabsTrigger value="batch" className="gap-1.5 text-xs">
              <ListPlus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>純文字批次建立</span>
            </TabsTrigger>
          </TabsList>

          <TabsContent value="url" className="space-y-3 pt-2">
            {!isOnline ? (
              <div
                role="status"
                data-testid="map-url-offline-notice"
                className="flex items-start gap-2 rounded-sm border border-dashed border-border bg-card px-3 py-2 text-xs text-muted-foreground"
              >
                <CloudOff className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                <span>
                  離線模式（暫無即時短網址解析服務，請於恢復連線後使用或改為手動輸入座標）
                </span>
              </div>
            ) : null}

            <div className="space-y-1.5">
              <Label htmlFor="quick-import-map-url">Google Maps 分享短網址或完整網址</Label>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  id="quick-import-map-url"
                  type="url"
                  placeholder="https://maps.app.goo.gl/... 或 https://www.google.com/maps/..."
                  value={mapUrlInput}
                  onChange={(e) => setMapUrlInput(e.target.value)}
                  disabled={isResolvingUrl || isSavingSingle || !isOnline}
                />
                <Button
                  type="button"
                  variant="outline"
                  disabled={
                    !isOnline ||
                    isResolvingUrl ||
                    isSavingSingle ||
                    mapUrlInput.trim().length === 0
                  }
                  onClick={handleResolveMapUrl}
                  className="shrink-0 bg-card text-xs"
                >
                  {isResolvingUrl ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>解析連結</span>
                </Button>
              </div>
            </div>

            {urlNotice ? (
              <div
                role="status"
                style={{
                  borderColor:
                    "color-mix(in srgb, var(--stamp-attraction) 45%, transparent)",
                  backgroundColor:
                    "color-mix(in srgb, var(--stamp-attraction) 10%, transparent)",
                }}
                className="flex items-start gap-2 rounded-sm border px-3 py-2 text-xs text-foreground"
              >
                <AlertCircle
                  className="mt-0.5 h-4 w-4 shrink-0 text-[color:var(--stamp-attraction)]"
                  aria-hidden="true"
                />
                <span>{urlNotice}</span>
              </div>
            ) : null}

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="quick-import-url-title">地點／行程名稱</Label>
                <Input
                  id="quick-import-url-title"
                  placeholder="例如：札幌時計台"
                  value={urlTitle}
                  onChange={(e) => setUrlTitle(e.target.value)}
                  disabled={isSavingSingle}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="quick-import-url-category">分類印章</Label>
                <Select
                  value={urlCategory}
                  onValueChange={(value) =>
                    setUrlCategory(value as ItineraryCategory)
                  }
                  disabled={isSavingSingle}
                >
                  <SelectTrigger id="quick-import-url-category">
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
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="quick-import-url-start">開始時間</Label>
                <Input
                  id="quick-import-url-start"
                  type="time"
                  className="font-mono tabular-nums"
                  value={urlStartTime}
                  onChange={(e) => setUrlStartTime(e.target.value)}
                  disabled={isSavingSingle}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="quick-import-url-end">結束時間</Label>
                <Input
                  id="quick-import-url-end"
                  type="time"
                  className="font-mono tabular-nums"
                  value={urlEndTime}
                  onChange={(e) => setUrlEndTime(e.target.value)}
                  disabled={isSavingSingle}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="quick-import-url-lat">緯度（可選）</Label>
                <Input
                  id="quick-import-url-lat"
                  type="number"
                  step="any"
                  className="font-mono text-xs tabular-nums"
                  placeholder="43.0626"
                  value={urlLat}
                  onChange={(e) => setUrlLat(e.target.value)}
                  disabled={isSavingSingle}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="quick-import-url-lng">經度（可選）</Label>
                <Input
                  id="quick-import-url-lng"
                  type="number"
                  step="any"
                  className="font-mono text-xs tabular-nums"
                  placeholder="141.3535"
                  value={urlLng}
                  onChange={(e) => setUrlLng(e.target.value)}
                  disabled={isSavingSingle}
                />
              </div>
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                disabled={isSavingSingle}
                onClick={() => onOpenChange(false)}
              >
                取消
              </Button>
              <Button
                type="button"
                disabled={!isOnline || isSavingSingle || urlTitle.trim().length === 0}
                onClick={handleSaveSingleFromUrl}
              >
                {isSavingSingle ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : null}
                <span>加入當日行程</span>
              </Button>
            </DialogFooter>
          </TabsContent>

          <TabsContent value="batch" className="space-y-3 pt-2">
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="quick-import-batch-text">
                  貼上行程條列（每行一項）
                </Label>
                <span className="font-mono text-xs text-muted-foreground tabular-nums">
                  {draftRows.length} / {MAX_BATCH_IMPORT_ITEMS}
                </span>
              </div>
              <Textarea
                id="quick-import-batch-text"
                rows={4}
                placeholder={`09:00 札幌時計台\n- 12:30 湯咖哩 Garaku\n14:00-16:00 白色戀人公園`}
                value={batchText}
                onChange={(e) => handleParseBatchText(e.target.value)}
                disabled={isSavingBatch}
              />
              {exceedsLimit ? (
                <p className="text-xs text-destructive">
                  超過單次上限 {MAX_BATCH_IMPORT_ITEMS} 筆，已自動截取前{" "}
                  {MAX_BATCH_IMPORT_ITEMS} 筆預覽。
                </p>
              ) : null}
            </div>

            {draftRows.length > 0 ? (
              <div
                data-testid="batch-import-preview-list"
                className="max-h-60 space-y-2 overflow-y-auto rounded-md border border-border bg-card p-2.5"
              >
                {draftRows.map((row, idx) => (
                  <div
                    key={row.key}
                    className="flex flex-wrap items-center gap-2 rounded-sm border border-border bg-surface p-2"
                  >
                    <Input
                      aria-label={`第 ${idx + 1} 項時間`}
                      type="time"
                      className="h-8 w-[108px] font-mono text-xs tabular-nums"
                      value={row.startTime}
                      onChange={(e) =>
                        setDraftRows((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? { ...item, startTime: e.target.value }
                              : item,
                          ),
                        )
                      }
                      disabled={isSavingBatch}
                    />
                    <Select
                      value={row.category}
                      onValueChange={(value) =>
                        setDraftRows((prev) =>
                          prev.map((item, i) =>
                            i === idx
                              ? { ...item, category: value as ItineraryCategory }
                              : item,
                          ),
                        )
                      }
                      disabled={isSavingBatch}
                    >
                      <SelectTrigger className="h-8 w-[92px] text-xs">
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
                    <Input
                      aria-label={`第 ${idx + 1} 項名稱`}
                      type="text"
                      className="h-8 min-w-[140px] flex-1 text-xs"
                      value={row.title}
                      onChange={(e) =>
                        setDraftRows((prev) =>
                          prev.map((item, i) =>
                            i === idx ? { ...item, title: e.target.value } : item,
                          ),
                        )
                      }
                      disabled={isSavingBatch}
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label={`移除第 ${idx + 1} 項`}
                      disabled={isSavingBatch}
                      onClick={() =>
                        setDraftRows((prev) => prev.filter((_, i) => i !== idx))
                      }
                      className="h-8 w-8 shrink-0 text-destructive"
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                ))}
              </div>
            ) : (
              <div className="rounded-md border border-dashed border-border bg-card px-3 py-4 text-center text-xs text-muted-foreground">
                輸入或貼上多行文字後，系統會自動辨識時間與分類供即時預覽微調。
              </div>
            )}

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                disabled={isSavingBatch}
                onClick={() => onOpenChange(false)}
              >
                取消
              </Button>
              <Button
                type="button"
                data-testid="batch-import-submit-btn"
                disabled={!isOnline || isSavingBatch || draftRows.length === 0}
                onClick={handleSubmitBatch}
              >
                {isSavingBatch ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : null}
                <span>
                  批次加入 DAY {String(day.dayNumber).padStart(2, "0")}（
                  {draftRows.length}）
                </span>
              </Button>
            </DialogFooter>
          </TabsContent>
        </Tabs>
      </DialogContent>
    </Dialog>
  );
}
