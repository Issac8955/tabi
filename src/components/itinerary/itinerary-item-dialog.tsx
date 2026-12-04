"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Loader2 } from "lucide-react";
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
import {
  CATEGORY_META,
  ITINERARY_CATEGORIES,
  type ItineraryCategory,
} from "@/lib/constants";
import { addDaysToIsoDate } from "@/lib/date";
import type { ItineraryItemRecord } from "@/services/itinerary";
import type { TripDayRecord } from "@/services/trips";

interface ItineraryItemDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tripId: string;
  tripStartDate: string;
  days: TripDayRecord[];
  defaultTripDayId: string | null;
  editingItem?: ItineraryItemRecord | null;
  onSaved: () => void;
}

interface ItemFormState {
  assignment: string; // "wishlist" or tripDayId
  category: ItineraryCategory;
  title: string;
  startTime: string;
  endTime: string;
  locationName: string;
  address: string;
  localAddress: string;
  mapUrl: string;
  notes: string;
}

function buildInitialState(
  defaultTripDayId: string | null,
  editingItem?: ItineraryItemRecord | null,
): ItemFormState {
  if (editingItem) {
    return {
      assignment:
        editingItem.status === "wishlist" || !editingItem.tripDayId
          ? "wishlist"
          : editingItem.tripDayId,
      category: editingItem.category,
      title: editingItem.title,
      startTime: editingItem.startTime ?? "",
      endTime: editingItem.endTime ?? "",
      locationName: editingItem.locationName ?? "",
      address: editingItem.address ?? "",
      localAddress: editingItem.localAddress ?? "",
      mapUrl: editingItem.mapUrl ?? "",
      notes: editingItem.notes ?? "",
    };
  }

  return {
    assignment: defaultTripDayId ?? "wishlist",
    category: "attraction",
    title: "",
    startTime: "",
    endTime: "",
    locationName: "",
    address: "",
    localAddress: "",
    mapUrl: "",
    notes: "",
  };
}

export function ItineraryItemDialog({
  open,
  onOpenChange,
  tripId,
  tripStartDate,
  days,
  defaultTripDayId,
  editingItem = null,
  onSaved,
}: ItineraryItemDialogProps) {
  const [form, setForm] = useState<ItemFormState>(() =>
    buildInitialState(defaultTripDayId, editingItem),
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setErrorMessage(null);
      setForm(buildInitialState(defaultTripDayId, editingItem));
    }
  }, [open, defaultTripDayId, editingItem]);

  const isEdit = Boolean(editingItem);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    setIsSubmitting(true);

    const isWishlist = form.assignment === "wishlist";
    const payload = {
      tripDayId: isWishlist ? null : form.assignment,
      status: isWishlist ? ("wishlist" as const) : ("scheduled" as const),
      category: form.category,
      title: form.title,
      startTime: form.startTime || null,
      endTime: form.endTime || null,
      locationName: form.locationName || null,
      address: form.address || null,
      localAddress: form.localAddress || null,
      mapUrl: form.mapUrl || null,
      notes: form.notes || null,
    };

    try {
      const result = editingItem
        ? await updateItineraryItemAction(tripId, editingItem.id, payload)
        : await createItineraryItemAction(tripId, payload);

      if (!result.ok) {
        setErrorMessage(result.message);
        toast.error(result.message);
        return;
      }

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
          {errorMessage ? (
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
                onValueChange={(value) =>
                  setForm({ ...form, category: value as ItineraryCategory })
                }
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
                onValueChange={(assignment) => setForm({ ...form, assignment })}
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
            <Input
              id="item-map-url"
              type="url"
              placeholder="https://maps.google.com/?q=..."
              maxLength={2048}
              disabled={isSubmitting}
              value={form.mapUrl}
              onChange={(e) => setForm({ ...form, mapUrl: e.target.value })}
            />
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
