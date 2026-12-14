"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { AtSign, Loader2, MessageSquare, Send, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import {
  extractMentionedUserIds,
  parseCommentTextSegments,
} from "@/lib/collab-comments";
import type { TripMemberSummary } from "@/services/collaboration";
import type { ItineraryItemWithVotes } from "@/services/itinerary";
import type { ItineraryCommentDetail } from "@/services/itinerary-comments";

interface ItemCommentsDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tripId: string;
  item: ItineraryItemWithVotes | null;
  members: TripMemberSummary[];
  currentUserId: string;
  isTripOwner: boolean;
  canEdit: boolean;
  isOffline: boolean;
  onCommentCountChange?: (itemId: string, count: number) => void;
}

export function ItemCommentsDialog({
  open,
  onOpenChange,
  tripId,
  item,
  members,
  currentUserId,
  isTripOwner,
  canEdit,
  isOffline,
  onCommentCountChange,
}: ItemCommentsDialogProps) {
  const [comments, setComments] = useState<ItineraryCommentDetail[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [content, setContent] = useState("");
  const [showMentionMenu, setShowMentionMenu] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [deletingCommentId, setDeletingCommentId] = useState<string | null>(
    null,
  );
  const onCommentCountChangeRef = useRef(onCommentCountChange);
  onCommentCountChangeRef.current = onCommentCountChange;

  const itemId = item?.id ?? null;
  const memberNames = members.map((m) => m.userName);
  const memberOptions = members.map((m) => ({
    userId: m.userId,
    name: m.userName,
  }));

  useEffect(() => {
    if (!open || !itemId) {
      return;
    }

    const controller = new AbortController();
    setIsLoading(true);
    setContent("");
    setShowMentionMenu(false);

    fetch(`/api/trips/${tripId}/items/${itemId}/comments`, {
      signal: controller.signal,
    })
      .then(async (res) => {
        const json = (await res.json()) as {
          ok?: boolean;
          data?: { comments: ItineraryCommentDetail[] };
          message?: string;
        };
        if (!res.ok || !json.ok || !json.data) {
          throw new Error(json.message ?? "載入留言失敗");
        }
        setComments(json.data.comments);
        onCommentCountChangeRef.current?.(itemId, json.data.comments.length);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted) return;
        const message = err instanceof Error ? err.message : "載入留言失敗";
        toast.error(message);
      })
      .finally(() => {
        if (!controller.signal.aborted) {
          setIsLoading(false);
        }
      });

    return () => controller.abort();
  }, [open, itemId, tripId]);

  function handleContentChange(nextValue: string) {
    setContent(nextValue);
    const endsWithAt = /(^|\s)@[^\s@]*$/.test(nextValue);
    setShowMentionMenu(endsWithAt);
  }

  function insertMention(memberName: string) {
    setContent((prev) => {
      const replaced = prev.replace(/(^|\s)@[^\s@]*$/, `$1@${memberName} `);
      if (replaced !== prev) {
        return replaced;
      }
      const needsSpace = prev.length > 0 && !/\s$/.test(prev);
      return `${prev}${needsSpace ? " " : ""}@${memberName} `;
    });
    setShowMentionMenu(false);
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!item || !canEdit || isOffline) return;

    const trimmed = content.trim();
    if (!trimmed) {
      toast.error("請輸入留言內容");
      return;
    }

    const mentionedUserIds = extractMentionedUserIds(trimmed, memberOptions);
    setIsSubmitting(true);
    try {
      const res = await fetch(
        `/api/trips/${tripId}/items/${item.id}/comments`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            content: trimmed,
            mentionedUserIds,
          }),
        },
      );
      const json = (await res.json()) as {
        ok?: boolean;
        data?: { comment: ItineraryCommentDetail };
        message?: string;
      };
      if (!res.ok || !json.ok || !json.data) {
        toast.error(json.message ?? "送出留言失敗");
        return;
      }

      const nextComments = [...comments, json.data.comment];
      setComments(nextComments);
      setContent("");
      setShowMentionMenu(false);
      onCommentCountChange?.(item.id, nextComments.length);
      toast.success("已送出討論留言");
    } catch {
      toast.error("送出留言時發生異常");
    } finally {
      setIsSubmitting(false);
    }
  }

  async function handleDelete(commentId: string) {
    if (!item || !canEdit || isOffline) return;
    setDeletingCommentId(commentId);
    try {
      const res = await fetch(`/api/trips/${tripId}/comments/${commentId}`, {
        method: "DELETE",
      });
      const json = (await res.json()) as { ok?: boolean; message?: string };
      if (!res.ok || !json.ok) {
        toast.error(json.message ?? "刪除留言失敗");
        return;
      }
      const nextComments = comments.filter((c) => c.id !== commentId);
      setComments(nextComments);
      onCommentCountChange?.(item.id, nextComments.length);
      toast.success("已刪除留言");
    } catch {
      toast.error("刪除留言時發生異常");
    } finally {
      setDeletingCommentId(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        data-testid="item-comments-dialog"
        className="max-h-[90vh] overflow-y-auto bg-card sm:max-w-lg"
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <MessageSquare className="h-4 w-4" aria-hidden="true" />
            <span className="truncate">
              {item ? `${item.title} · 行程留言串` : "行程留言串"}
            </span>
          </DialogTitle>
          <DialogDescription>
            與旅伴討論訂位、集合細節或備案想法，可輸入 @ 提及同團成員（純文字安全渲染）。
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {isLoading ? (
            <div className="flex items-center justify-center gap-2 py-8 font-mono text-xs text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              <span>載入討論留言中…</span>
            </div>
          ) : comments.length === 0 ? (
            <div className="rounded-md border border-dashed border-border bg-surface px-4 py-6 text-center text-xs text-muted-foreground">
              尚無討論留言。輸入想法並加上 @成員 提醒旅伴查看。
            </div>
          ) : (
            <div className="max-h-[45vh] space-y-2 overflow-y-auto pr-1">
              {comments.map((comment) => {
                const canDelete =
                  canEdit &&
                  !isOffline &&
                  (comment.authorId === currentUserId || isTripOwner);
                const segments = parseCommentTextSegments(
                  comment.content,
                  memberNames,
                );

                return (
                  <div
                    key={comment.id}
                    data-testid={`comment-row-${comment.id}`}
                    className="flex items-start justify-between gap-2 rounded-sm border border-border bg-surface px-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2 font-mono text-[11px] text-muted-foreground">
                        <span className="font-semibold text-foreground">
                          {comment.authorName}
                        </span>
                        <span>
                          {new Date(comment.createdAt).toLocaleString("zh-TW", {
                            month: "2-digit",
                            day: "2-digit",
                            hour: "2-digit",
                            minute: "2-digit",
                          })}
                        </span>
                      </div>

                      <p
                        data-testid={`comment-content-${comment.id}`}
                        className="break-words leading-relaxed text-foreground"
                      >
                        {segments.map((seg, idx) =>
                          seg.type === "mention" ? (
                            <span
                              key={`${comment.id}-seg-${idx}`}
                              data-testid="comment-mention-pill"
                              style={{
                                color: "var(--stamp-transit)",
                                borderColor:
                                  "color-mix(in srgb, var(--stamp-transit) 45%, transparent)",
                                backgroundColor:
                                  "color-mix(in srgb, var(--stamp-transit) 12%, transparent)",
                              }}
                              className="mx-0.5 inline-block rounded-sm border px-1 py-0.5 font-mono text-[11px] font-medium"
                            >
                              {seg.value}
                            </span>
                          ) : (
                            <span key={`${comment.id}-seg-${idx}`}>
                              {seg.value}
                            </span>
                          ),
                        )}
                      </p>
                    </div>

                    {canDelete ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        disabled={deletingCommentId === comment.id}
                        aria-label="刪除此留言"
                        onClick={() => handleDelete(comment.id)}
                        className="h-11 w-11 shrink-0 text-destructive hover:text-destructive"
                      >
                        {deletingCommentId === comment.id ? (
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
            </div>
          )}

          {canEdit && !isOffline ? (
            <form onSubmit={handleSubmit} className="space-y-2 border-t border-border pt-3">
              {showMentionMenu && members.length > 0 ? (
                <div
                  data-testid="comment-mention-menu"
                  className="flex flex-wrap items-center gap-1.5 rounded-sm border border-border bg-surface p-2"
                >
                  <span className="font-mono text-[11px] text-muted-foreground">
                    點選要提及的旅伴：
                  </span>
                  {members.map((member) => (
                    <Button
                      key={member.userId}
                      type="button"
                      variant="outline"
                      size="sm"
                      data-testid={`mention-member-${member.userId}`}
                      onClick={() => insertMention(member.userName)}
                      className="min-h-[36px] bg-card px-2.5 text-xs"
                    >
                      @{member.userName}
                    </Button>
                  ))}
                </div>
              ) : null}

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid="comment-mention-trigger"
                  onClick={() => setShowMentionMenu((prev) => !prev)}
                  className="min-h-[44px] gap-1 bg-surface px-2.5 text-xs"
                >
                  <AtSign className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>提及</span>
                </Button>

                <Input
                  type="text"
                  maxLength={1000}
                  data-testid="comment-content-input"
                  disabled={isSubmitting}
                  placeholder="輸入留言（可輸入 @ 選擇同團成員）…"
                  value={content}
                  onChange={(e) => handleContentChange(e.target.value)}
                  className="min-h-[44px] min-w-[160px] flex-1 bg-surface text-sm"
                />

                <Button
                  type="submit"
                  size="sm"
                  disabled={isSubmitting}
                  data-testid="comment-submit-btn"
                  className="min-h-[44px] gap-1.5 px-3"
                >
                  {isSubmitting ? (
                    <Loader2
                      className="h-3.5 w-3.5 animate-spin"
                      aria-hidden="true"
                    />
                  ) : (
                    <Send className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  <span>送出</span>
                </Button>
              </div>
            </form>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}
