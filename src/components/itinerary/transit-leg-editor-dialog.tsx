"use client";

import { useEffect, useState, type FormEvent } from "react";
import { Loader2, Trash2 } from "lucide-react";
import { toast } from "sonner";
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
import { TRANSIT_LEG_MODES, type TransitLegMode } from "@/db/schema";
import { TRANSIT_LEG_MODE_META } from "@/lib/transit-assistant";
import type { TripTransitLegRecord } from "@/services/transit-legs";

interface TransitLegEditorDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tripId: string;
  fromItem: { id: string; title: string; endTime: string | null } | null;
  toItem: { id: string; title: string; startTime: string | null } | null;
  existingLeg: TripTransitLegRecord | null;
  onSaved: (leg: TripTransitLegRecord) => void;
  onDeleted: (deletedLegId: string) => void;
}

export function TransitLegEditorDialog({
  open,
  onOpenChange,
  tripId,
  fromItem,
  toItem,
  existingLeg,
  onSaved,
  onDeleted,
}: TransitLegEditorDialogProps) {
  const [mode, setMode] = useState<TransitLegMode>("transit");
  const [lineName, setLineName] = useState("");
  const [platform, setPlatform] = useState("");
  const [departureStation, setDepartureStation] = useState("");
  const [departureStationLocal, setDepartureStationLocal] = useState("");
  const [arrivalStation, setArrivalStation] = useState("");
  const [arrivalStationLocal, setArrivalStationLocal] = useState("");
  const [plannedDepartureTime, setPlannedDepartureTime] = useState("");
  const [plannedArrivalTime, setPlannedArrivalTime] = useState("");
  const [backupDepartureTime, setBackupDepartureTime] = useState("");
  const [backupArrivalTime, setBackupArrivalTime] = useState("");
  const [estimatedMinutes, setEstimatedMinutes] = useState("");
  const [fareNote, setFareNote] = useState("");
  const [note, setNote] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  useEffect(() => {
    if (!open) {
      return;
    }
    setMode(existingLeg?.mode ?? "transit");
    setLineName(existingLeg?.lineName ?? "");
    setPlatform(existingLeg?.platform ?? "");
    setDepartureStation(existingLeg?.departureStation ?? "");
    setDepartureStationLocal(existingLeg?.departureStationLocal ?? "");
    setArrivalStation(existingLeg?.arrivalStation ?? "");
    setArrivalStationLocal(existingLeg?.arrivalStationLocal ?? "");
    setPlannedDepartureTime(existingLeg?.plannedDepartureTime ?? "");
    setPlannedArrivalTime(existingLeg?.plannedArrivalTime ?? "");
    setBackupDepartureTime(existingLeg?.backupDepartureTime ?? "");
    setBackupArrivalTime(existingLeg?.backupArrivalTime ?? "");
    setEstimatedMinutes(
      existingLeg?.estimatedMinutes ? String(existingLeg.estimatedMinutes) : "",
    );
    setFareNote(existingLeg?.fareNote ?? "");
    setNote(existingLeg?.note ?? "");
  }, [open, existingLeg, fromItem?.id, toItem?.id]);

  if (!fromItem || !toItem) {
    return null;
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!fromItem || !toItem) {
      return;
    }

    let parsedMinutes: number | null = null;
    if (estimatedMinutes.trim().length > 0) {
      const n = Number(estimatedMinutes.trim());
      if (!Number.isInteger(n) || n < 1 || n > 1440) {
        toast.error("預計交通分鐘數必須為 1 至 1440 的整數");
        return;
      }
      parsedMinutes = n;
    }

    setIsSaving(true);
    try {
      const res = await fetch(`/api/trips/${tripId}/transit-legs`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fromItemId: fromItem.id,
          toItemId: toItem.id,
          mode,
          lineName: lineName || null,
          platform: platform || null,
          departureStation: departureStation || null,
          departureStationLocal: departureStationLocal || null,
          arrivalStation: arrivalStation || null,
          arrivalStationLocal: arrivalStationLocal || null,
          plannedDepartureTime: plannedDepartureTime || null,
          plannedArrivalTime: plannedArrivalTime || null,
          backupDepartureTime: backupDepartureTime || null,
          backupArrivalTime: backupArrivalTime || null,
          estimatedMinutes: parsedMinutes,
          fareNote: fareNote || null,
          note: note || null,
        }),
      });

      const json = (await res.json()) as {
        ok?: boolean;
        data?: { leg?: TripTransitLegRecord };
        message?: string;
      };

      if (!res.ok || !json.ok || !json.data?.leg) {
        toast.error(json.message ?? "儲存交通銜接失敗，請檢查欄位格式");
        return;
      }

      toast.success("已儲存點對點轉乘班次");
      onSaved(json.data.leg);
      onOpenChange(false);
    } catch {
      toast.error("儲存交通銜接時發生異常，請稍後再試");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleDelete() {
    if (!existingLeg) {
      return;
    }
    setIsDeleting(true);
    try {
      const res = await fetch(
        `/api/trips/${tripId}/transit-legs/${existingLeg.id}`,
        { method: "DELETE" },
      );
      const json = (await res.json()) as {
        ok?: boolean;
        data?: { deletedLegId?: string };
        message?: string;
      };

      if (!res.ok || !json.ok) {
        toast.error(json.message ?? "移除交通銜接失敗");
        return;
      }

      toast.success("已移除此段轉乘班次");
      onDeleted(existingLeg.id);
      onOpenChange(false);
    } catch {
      toast.error("移除交通銜接時發生異常");
    } finally {
      setIsDeleting(false);
    }
  }

  const disabled = isSaving || isDeleting;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="transit-leg-editor-dialog"
        className="max-h-[90vh] w-[calc(100vw-1.5rem)] max-w-lg overflow-y-auto"
      >
        <DialogHeader>
          <DialogTitle>編輯點對點轉乘班次</DialogTitle>
          <DialogDescription className="break-words">
            {fromItem.title} → {toItem.title}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="transit-leg-mode">交通方式</Label>
              <Select
                disabled={disabled}
                value={mode}
                onValueChange={(value) => setMode(value as TransitLegMode)}
              >
                <SelectTrigger id="transit-leg-mode" className="min-h-[44px]">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {TRANSIT_LEG_MODES.map((m) => (
                    <SelectItem key={m} value={m}>
                      {TRANSIT_LEG_MODE_META[m].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="transit-leg-minutes">
                預計交通分鐘（選填，可自動推算）
              </Label>
              <Input
                id="transit-leg-minutes"
                type="number"
                min={1}
                max={1440}
                placeholder="例如 35"
                disabled={disabled}
                value={estimatedMinutes}
                onChange={(e) => setEstimatedMinutes(e.target.value)}
                className="min-h-[44px] font-mono tabular-nums"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="transit-leg-line">路線／班次名稱</Label>
              <Input
                id="transit-leg-line"
                maxLength={120}
                placeholder="JR 函館本線（快速機場號）"
                disabled={disabled}
                value={lineName}
                onChange={(e) => setLineName(e.target.value)}
                className="min-h-[44px]"
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="transit-leg-platform">月台／乘車處</Label>
              <Input
                id="transit-leg-platform"
                maxLength={60}
                placeholder="5號月台 / 站前 3號乘車處"
                disabled={disabled}
                value={platform}
                onChange={(e) => setPlatform(e.target.value)}
                className="min-h-[44px]"
              />
            </div>
          </div>

          {/* Bilingual Station Fields */}
          <div className="space-y-3 rounded-md border border-dashed border-border bg-card p-3">
            <p className="font-mono text-[11px] font-semibold tracking-wider text-muted-foreground uppercase">
              雙語站牌卡資訊（供問路與司機對照）
            </p>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="transit-leg-dep-station">上車站名（中文）</Label>
                <Input
                  id="transit-leg-dep-station"
                  maxLength={120}
                  placeholder="札幌站"
                  disabled={disabled}
                  value={departureStation}
                  onChange={(e) => setDepartureStation(e.target.value)}
                  className="min-h-[44px]"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="transit-leg-dep-local">
                  上車站名（當地原文）
                </Label>
                <Input
                  id="transit-leg-dep-local"
                  maxLength={120}
                  placeholder="札幌駅"
                  disabled={disabled}
                  value={departureStationLocal}
                  onChange={(e) => setDepartureStationLocal(e.target.value)}
                  className="min-h-[44px]"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="transit-leg-arr-station">落車站名（中文）</Label>
                <Input
                  id="transit-leg-arr-station"
                  maxLength={120}
                  placeholder="美瑛站前"
                  disabled={disabled}
                  value={arrivalStation}
                  onChange={(e) => setArrivalStation(e.target.value)}
                  className="min-h-[44px]"
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="transit-leg-arr-local">
                  落車站名（當地原文）
                </Label>
                <Input
                  id="transit-leg-arr-local"
                  maxLength={120}
                  placeholder="美瑛駅前"
                  disabled={disabled}
                  value={arrivalStationLocal}
                  onChange={(e) => setArrivalStationLocal(e.target.value)}
                  className="min-h-[44px]"
                />
              </div>
            </div>
          </div>

          {/* Planned & Backup Times */}
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label htmlFor="transit-leg-plan-dep">預定出發 (HH:MM)</Label>
              <Input
                id="transit-leg-plan-dep"
                type="time"
                disabled={disabled}
                value={plannedDepartureTime}
                onChange={(e) => setPlannedDepartureTime(e.target.value)}
                className="min-h-[44px] font-mono tabular-nums"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="transit-leg-plan-arr">預定抵達 (HH:MM)</Label>
              <Input
                id="transit-leg-plan-arr"
                type="time"
                disabled={disabled}
                value={plannedArrivalTime}
                onChange={(e) => setPlannedArrivalTime(e.target.value)}
                className="min-h-[44px] font-mono tabular-nums"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="transit-leg-backup-dep">備用下一班出發</Label>
              <Input
                id="transit-leg-backup-dep"
                type="time"
                disabled={disabled}
                value={backupDepartureTime}
                onChange={(e) => setBackupDepartureTime(e.target.value)}
                className="min-h-[44px] font-mono tabular-nums"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="transit-leg-backup-arr">備用下一班抵達</Label>
              <Input
                id="transit-leg-backup-arr"
                type="time"
                disabled={disabled}
                value={backupArrivalTime}
                onChange={(e) => setBackupArrivalTime(e.target.value)}
                className="min-h-[44px] font-mono tabular-nums"
              />
            </div>
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="transit-leg-fare">車費／IC 卡備註（選填）</Label>
            <Input
              id="transit-leg-fare"
              maxLength={100}
              placeholder="¥750 / IC卡可"
              disabled={disabled}
              value={fareNote}
              onChange={(e) => setFareNote(e.target.value)}
              className="min-h-[44px]"
            />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="transit-leg-note">轉乘備註（選填，僅團員可見）</Label>
            <Textarea
              id="transit-leg-note"
              maxLength={300}
              rows={2}
              placeholder="例如：後車廂離出口最近、請先買整理券"
              disabled={disabled}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </div>

          <DialogFooter className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
            {existingLeg ? (
              <Button
                type="button"
                variant="outline"
                disabled={disabled}
                data-testid="transit-leg-delete-btn"
                onClick={handleDelete}
                className="min-h-[44px] border-destructive/40 text-destructive hover:bg-destructive/10"
              >
                {isDeleting ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                )}
                <span>移除班次</span>
              </Button>
            ) : (
              <span className="hidden sm:inline" />
            )}

            <div className="flex flex-col-reverse gap-2 sm:flex-row">
              <Button
                type="button"
                variant="outline"
                disabled={disabled}
                onClick={() => onOpenChange(false)}
                className="min-h-[44px]"
              >
                取消
              </Button>
              <Button
                type="submit"
                disabled={disabled}
                data-testid="transit-leg-save-btn"
                className="min-h-[44px]"
              >
                {isSaving ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : null}
                <span>儲存班次</span>
              </Button>
            </div>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
