"use client";

import { useEffect, useState, type FormEvent } from "react";
import dynamic from "next/dynamic";
import { Loader2, MapPin } from "lucide-react";
import { toast } from "sonner";
import { createTripPinAction } from "@/actions/pins";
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
import {
  TRIP_PIN_CATEGORIES,
  TRIP_PIN_CATEGORY_META,
  type TripPinCategoryValue,
} from "@/lib/constants";
import { isValidCoordinates } from "@/lib/maps";
import { DEFAULT_MAP_CENTER } from "@/lib/route-map";
import type { TripPinRecord } from "@/services/pins";

const DynamicCoordinatePicker = dynamic(
  () =>
    import("@/components/itinerary/leaflet-coordinate-picker").then(
      (mod) => mod.LeafletCoordinatePicker,
    ),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-[200px] w-full items-center justify-center rounded-md border border-border bg-card font-mono text-xs text-muted-foreground">
        正在載入地圖選點…
      </div>
    ),
  },
);

interface TripPinDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tripId: string;
  defaultCenter?: { lat: number; lng: number; zoom: number };
  onCreated: (pin: TripPinRecord) => void;
}

export function TripPinDialog({
  open,
  onOpenChange,
  tripId,
  defaultCenter = DEFAULT_MAP_CENTER,
  onCreated,
}: TripPinDialogProps) {
  const [label, setLabel] = useState("");
  const [category, setCategory] = useState<TripPinCategoryValue>("hotel");
  const [lat, setLat] = useState("");
  const [lng, setLng] = useState("");
  const [note, setNote] = useState("");
  const [showPicker, setShowPicker] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  useEffect(() => {
    if (open) {
      setLabel("");
      setCategory("hotel");
      setLat("");
      setLng("");
      setNote("");
      setShowPicker(false);
    }
  }, [open]);

  const parsedLat = lat.trim() ? Number(lat.trim()) : null;
  const parsedLng = lng.trim() ? Number(lng.trim()) : null;
  const hasValidCoords = isValidCoordinates(parsedLat, parsedLng);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!label.trim()) {
      toast.error("請輸入地標名稱");
      return;
    }
    if (!hasValidCoords || parsedLat === null || parsedLng === null) {
      toast.error("請填入有效的經緯度座標或點擊地圖定位");
      return;
    }

    setIsSubmitting(true);
    try {
      const result = await createTripPinAction(tripId, {
        label: label.trim(),
        category,
        lat: parsedLat,
        lng: parsedLng,
        note: note.trim() || null,
      });

      if (!result.ok) {
        toast.error(result.message);
        return;
      }

      toast.success(`已新增常駐地標「${result.data.pin.label}」`);
      onCreated(result.data.pin);
      onOpenChange(false);
    } catch {
      toast.error("新增常駐地標時發生異常，請稍後再試。");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="trip-pin-dialog"
        className="max-h-[90vh] overflow-y-auto"
      >
        <DialogHeader>
          <DialogTitle>新增常駐參考地標</DialogTitle>
          <DialogDescription>
            在地圖上固定顯示下榻酒店、主要車站、便利店或集合點，方便隨時對照位置。
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="pin-label">地標名稱</Label>
              <Input
                id="pin-label"
                placeholder="例如：札幌大通格蘭飯店"
                maxLength={80}
                required
                disabled={isSubmitting}
                value={label}
                onChange={(e) => setLabel(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="pin-category">地標類型</Label>
              <Select
                disabled={isSubmitting}
                value={category}
                onValueChange={(value) =>
                  setCategory(value as TripPinCategoryValue)
                }
              >
                <SelectTrigger id="pin-category">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TRIP_PIN_CATEGORIES.map((cat) => (
                    <SelectItem key={cat} value={cat}>
                      {TRIP_PIN_CATEGORY_META[cat].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <div className="space-y-2 rounded-md border border-border bg-card p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-xs font-semibold text-foreground uppercase">
                地標座標
              </span>
              <Button
                type="button"
                variant={showPicker ? "default" : "outline"}
                size="sm"
                disabled={isSubmitting}
                onClick={() => setShowPicker((prev) => !prev)}
                className="h-7 px-2.5 text-xs"
              >
                <MapPin className="h-3 w-3" aria-hidden="true" />
                <span>{showPicker ? "收起地圖選點" : "地圖點選定位"}</span>
              </Button>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1">
                <Label htmlFor="pin-lat" className="text-xs">
                  緯度（Lat）
                </Label>
                <Input
                  id="pin-lat"
                  type="number"
                  step="any"
                  required
                  min={-90}
                  max={90}
                  placeholder="43.0604"
                  disabled={isSubmitting}
                  className="bg-surface font-mono text-xs tabular-nums"
                  value={lat}
                  onChange={(e) => setLat(e.target.value)}
                />
              </div>

              <div className="space-y-1">
                <Label htmlFor="pin-lng" className="text-xs">
                  經度（Lng）
                </Label>
                <Input
                  id="pin-lng"
                  type="number"
                  step="any"
                  required
                  min={-180}
                  max={180}
                  placeholder="141.3512"
                  disabled={isSubmitting}
                  className="bg-surface font-mono text-xs tabular-nums"
                  value={lng}
                  onChange={(e) => setLng(e.target.value)}
                />
              </div>
            </div>

            {showPicker ? (
              <DynamicCoordinatePicker
                lat={hasValidCoords ? parsedLat : null}
                lng={hasValidCoords ? parsedLng : null}
                defaultCenter={defaultCenter}
                onChange={({ lat: nextLat, lng: nextLng }) => {
                  setLat(String(nextLat));
                  setLng(String(nextLng));
                }}
              />
            ) : null}
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="pin-note">備註（可選）</Label>
            <Textarea
              id="pin-note"
              rows={2}
              maxLength={300}
              placeholder="例如：西口 3 號出口旁、24 小時營業"
              disabled={isSubmitting}
              value={note}
              onChange={(e) => setNote(e.target.value)}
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
              <span>儲存常駐地標</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
