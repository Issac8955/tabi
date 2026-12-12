"use client";

import { useState, type FormEvent } from "react";
import {
  ChevronDown,
  ChevronRight,
  Loader2,
  Lock,
  MessageSquarePlus,
  StickyNote,
  Trash2,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { ItineraryNoteVisibility } from "@/db/schema";
import type { ItineraryNoteDetail } from "@/services/itinerary-notes";

interface ItemNotesSectionProps {
  tripId: string;
  itemId: string;
  currentUserId: string;
  isTripOwner: boolean;
  canEdit: boolean;
  isOnline: boolean;
  notes: ItineraryNoteDetail[];
  onNoteCreated: (note: ItineraryNoteDetail) => void;
  onNoteDeleted: (noteId: string) => void;
}

export function ItemNotesSection({
  tripId,
  itemId,
  currentUserId,
  isTripOwner,
  canEdit,
  isOnline,
  notes,
  onNoteCreated,
  onNoteDeleted,
}: ItemNotesSectionProps) {
  const [expanded, setExpanded] = useState(notes.length > 0);
  const [content, setContent] = useState("");
  const [visibility, setVisibility] =
    useState<ItineraryNoteVisibility>("shared");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  if (!canEdit && notes.length === 0) {
    return null;
  }

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = content.trim();
    if (!trimmed) {
      toast.error("請輸入隨手筆記內容");
      return;
    }

    setIsSubmitting(true);
    try {
      const res = await fetch(
        `/api/trips/${tripId}/items/${itemId}/notes`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            visibility,
            content: trimmed,
          }),
        },
      );
      const json = (await res.json()) as {
        ok?: boolean;
        data?: { note: ItineraryNoteDetail };
        message?: string;
      };
      if (!res.ok || !json.ok || !json.data) {
        toast.error(json.message ?? "新增隨手筆記失敗");
        return;
      }

      onNoteCreated(json.data.note);
      setContent("");
      setExpanded(true);
      toast.success(
        visibility === "private"
          ? "已新增僅自己可見的私人隨手筆記"
          : "已新增團友可見隨手筆記",
      );
    } catch {
      toast.error("新增隨手筆記時發生異常");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleDelete(noteId: string) {
    setDeletingId(noteId);
    try {
      const res = await fetch(`/api/trips/${tripId}/notes/${noteId}`, {
        method: "DELETE",
      });
      const json = (await res.json()) as { ok?: boolean; message?: string };
      if (!res.ok || !json.ok) {
        toast.error(json.message ?? "刪除隨手筆記失敗");
        return;
      }
      onNoteDeleted(noteId);
      toast.success("已刪除隨手筆記");
    } catch {
      toast.error("刪除隨手筆記時發生異常");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div
      data-testid={`item-notes-section-${itemId}`}
      className="rounded-sm border border-dashed border-border bg-card/70"
    >
      <button
        type="button"
        aria-expanded={expanded}
        data-testid={`item-notes-toggle-${itemId}`}
        onClick={() => setExpanded((prev) => !prev)}
        className="flex w-full items-center justify-between gap-2 px-3 py-1.5 text-left font-mono text-[11px] font-medium text-muted-foreground hover:text-foreground"
      >
        <span className="inline-flex items-center gap-1.5">
          {expanded ? (
            <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <ChevronRight className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <StickyNote className="h-3 w-3" aria-hidden="true" />
          <span>隨手筆記（{notes.length}）</span>
        </span>
      </button>

      {expanded ? (
        <div className="space-y-2 border-t border-dashed border-border p-2.5">
          {notes.map((note) => {
            const isPrivate = note.visibility === "private";
            const canDelete =
              canEdit &&
              isOnline &&
              (isPrivate
                ? note.authorId === currentUserId
                : note.authorId === currentUserId || isTripOwner);

            return (
              <div
                key={note.id}
                data-testid={`item-note-row-${note.id}`}
                className="flex items-start justify-between gap-2 rounded-sm border border-border bg-surface px-2.5 py-2 text-xs"
              >
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {isPrivate ? (
                      <span
                        style={{
                          color: "var(--stamp-shopping)",
                          borderColor:
                            "color-mix(in srgb, var(--stamp-shopping) 45%, transparent)",
                          backgroundColor:
                            "color-mix(in srgb, var(--stamp-shopping) 12%, transparent)",
                        }}
                        className="inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-medium"
                      >
                        <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                        <span>僅自己可見</span>
                      </span>
                    ) : (
                      <span
                        style={{
                          color: "var(--stamp-flight)",
                          borderColor:
                            "color-mix(in srgb, var(--stamp-flight) 45%, transparent)",
                          backgroundColor:
                            "color-mix(in srgb, var(--stamp-flight) 12%, transparent)",
                        }}
                        className="inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-medium"
                      >
                        <Users className="h-2.5 w-2.5" aria-hidden="true" />
                        <span>團友可見</span>
                      </span>
                    )}
                    <span className="font-mono text-[10px] text-muted-foreground">
                      {note.authorName}
                    </span>
                  </div>
                  <p className="break-words leading-relaxed text-foreground">
                    {note.content}
                  </p>
                </div>

                {canDelete ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    disabled={deletingId === note.id}
                    aria-label="刪除此隨手筆記"
                    onClick={() => handleDelete(note.id)}
                    className="h-8 w-8 shrink-0 text-destructive hover:text-destructive"
                  >
                    {deletingId === note.id ? (
                      <Loader2
                        className="h-3.5 w-3.5 animate-spin"
                        aria-hidden="true"
                      />
                    ) : (
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                  </Button>
                ) : null}
              </div>
            );
          })}

          {canEdit && isOnline ? (
            <form onSubmit={handleCreate} className="space-y-2 pt-1">
              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  data-testid={`note-vis-shared-${itemId}`}
                  onClick={() => setVisibility("shared")}
                  className={
                    visibility === "shared"
                      ? "rounded-sm border border-foreground bg-foreground px-2 py-0.5 font-mono text-[10px] font-semibold text-background"
                      : "rounded-sm border border-border bg-surface px-2 py-0.5 font-mono text-[10px] text-muted-foreground"
                  }
                >
                  團友可見
                </button>
                <button
                  type="button"
                  data-testid={`note-vis-private-${itemId}`}
                  onClick={() => setVisibility("private")}
                  className={
                    visibility === "private"
                      ? "rounded-sm border border-foreground bg-foreground px-2 py-0.5 font-mono text-[10px] font-semibold text-background"
                      : "rounded-sm border border-border bg-surface px-2 py-0.5 font-mono text-[10px] text-muted-foreground"
                  }
                >
                  僅自己可見
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <Input
                  type="text"
                  data-testid={`note-input-${itemId}`}
                  maxLength={500}
                  disabled={isSubmitting}
                  placeholder={
                    visibility === "private"
                      ? "寫下僅自己可見的私人隨手筆記…"
                      : "寫下團友可見的現場備忘…"
                  }
                  value={content}
                  onChange={(e) => setContent(e.target.value)}
                  className="h-9 bg-surface text-xs"
                />
                <Button
                  type="submit"
                  size="sm"
                  data-testid={`note-submit-${itemId}`}
                  disabled={isSubmitting}
                  className="h-9 shrink-0 px-3"
                >
                  {isSubmitting ? (
                    <Loader2
                      className="h-3.5 w-3.5 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <MessageSquarePlus
                      className="h-3.5 w-3.5"
                      aria-hidden="true"
                    />
                  )}
                  <span>新增</span>
                </Button>
              </div>
            </form>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
