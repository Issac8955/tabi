"use client";

import { useState, type FormEvent } from "react";
import { Check, Loader2, Pencil, X } from "lucide-react";
import { toast } from "sonner";
import { updateTripDayAction } from "@/actions/itinerary";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { TripDayRecord } from "@/services/trips";

interface DayHeaderEditorProps {
  tripId: string;
  day: TripDayRecord;
  canEdit: boolean;
  onUpdated: () => void;
}

export function DayHeaderEditor({
  tripId,
  day,
  canEdit,
  onUpdated,
}: DayHeaderEditorProps) {
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [title, setTitle] = useState(day.title ?? "");
  const [notes, setNotes] = useState(day.notes ?? "");

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setIsSaving(true);

    try {
      const result = await updateTripDayAction(tripId, day.id, {
        title: title || null,
        notes: notes || null,
      });

      if (!result.ok) {
        toast.error(result.message);
        return;
      }

      toast.success(`已更新 DAY ${String(day.dayNumber).padStart(2, "0")} 主題`);
      setIsEditing(false);
      onUpdated();
    } catch {
      toast.error("更新當日主題時發生異常，請稍後再試。");
    } finally {
      setIsSaving(false);
    }
  }

  if (isEditing) {
    return (
      <form
        onSubmit={handleSubmit}
        className="flex flex-1 flex-col gap-2 sm:flex-row sm:items-center"
      >
        <div className="grid flex-1 grid-cols-1 gap-2 sm:grid-cols-2">
          <Input
            type="text"
            aria-label="當日主題"
            placeholder={`第 ${day.dayNumber} 天主題（例如：淺草與晴空塔）`}
            maxLength={100}
            disabled={isSaving}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            className="h-8 text-xs"
          />
          <Input
            type="text"
            aria-label="當日備註"
            placeholder="當日備註（選填）"
            maxLength={1000}
            disabled={isSaving}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            className="h-8 text-xs"
          />
        </div>
        <div className="flex items-center gap-1.5">
          <Button
            type="submit"
            size="sm"
            disabled={isSaving}
            className="h-8 px-2.5 text-xs"
          >
            {isSaving ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
            ) : (
              <Check className="h-3.5 w-3.5" aria-hidden="true" />
            )}
            <span>儲存</span>
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isSaving}
            onClick={() => {
              setTitle(day.title ?? "");
              setNotes(day.notes ?? "");
              setIsEditing(false);
            }}
            className="h-8 bg-surface px-2 text-xs"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </Button>
        </div>
      </form>
    );
  }

  return (
    <div className="flex flex-1 items-start justify-between gap-3">
      <div className="min-w-0 space-y-0.5">
        <p className="truncate text-sm font-semibold text-foreground">
          {day.title || `第 ${day.dayNumber} 天行程`}
        </p>
        {day.notes ? (
          <p className="break-words text-xs text-muted-foreground">
            {day.notes}
          </p>
        ) : null}
      </div>

      {canEdit ? (
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            setTitle(day.title ?? "");
            setNotes(day.notes ?? "");
            setIsEditing(true);
          }}
          className="h-7 shrink-0 px-2 text-xs text-muted-foreground"
        >
          <Pencil className="h-3 w-3" aria-hidden="true" />
          <span>編輯主題</span>
        </Button>
      ) : null}
    </div>
  );
}
