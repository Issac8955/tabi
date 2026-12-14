"use client";

import { useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  BarChart3,
  CalendarCheck,
  Check,
  Clock,
  Loader2,
  Plus,
  Trash2,
  XCircle,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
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
import { addDaysToIsoDate } from "@/lib/date";
import { cn } from "@/lib/utils";
import type { ItineraryItemWithVotes } from "@/services/itinerary";
import type { TripPollDetail } from "@/services/trip-polls";
import type { TripDayRecord } from "@/services/trips";

interface WishlistPollsBoxProps {
  tripId: string;
  tripStartDate: string;
  days: TripDayRecord[];
  wishlistItems: ItineraryItemWithVotes[];
  initialPolls: TripPollDetail[];
  canEdit: boolean;
  isOffline: boolean;
  onPromotedToDay?: (
    dayNumber: number,
    promotedItem: ItineraryItemWithVotes,
  ) => void;
}

interface DraftPollOption {
  key: string;
  title: string;
  note: string;
  wishlistItemId: string | null;
}

function formatDeadlineCountdown(closesAt: Date | string | null): string | null {
  if (!closesAt) return null;
  const targetMs = new Date(closesAt).getTime();
  if (Number.isNaN(targetMs)) return null;
  const diffMs = targetMs - Date.now();
  if (diffMs <= 0) {
    return "已截止";
  }
  const totalMinutes = Math.floor(diffMs / 60_000);
  if (totalMinutes < 60) {
    return `剩餘 ${Math.max(1, totalMinutes)} 分鐘`;
  }
  const totalHours = Math.floor(totalMinutes / 60);
  if (totalHours < 24) {
    return `剩餘 ${totalHours} 小時`;
  }
  const days = Math.floor(totalHours / 24);
  return `剩餘 ${days} 天`;
}

export function WishlistPollsBox({
  tripId,
  tripStartDate,
  days,
  wishlistItems,
  initialPolls,
  canEdit,
  isOffline,
  onPromotedToDay,
}: WishlistPollsBoxProps) {
  const router = useRouter();
  const [polls, setPolls] = useState<TripPollDetail[]>(initialPolls);
  const [busyPollId, setBusyPollId] = useState<string | null>(null);

  // Per-poll promotion selection state
  const [selectedOptionByPollId, setSelectedOptionByPollId] = useState<
    Record<string, string>
  >({});
  const [selectedDayByPollId, setSelectedDayByPollId] = useState<
    Record<string, string>
  >({});

  // Create poll dialog state
  const [createOpen, setCreateOpen] = useState(false);
  const [question, setQuestion] = useState("");
  const [allowMultiple, setAllowMultiple] = useState(false);
  const [closesAtLocal, setClosesAtLocal] = useState("");
  const [draftOptions, setDraftOptions] = useState<DraftPollOption[]>([
    { key: "opt-1", title: "", note: "", wishlistItemId: null },
    { key: "opt-2", title: "", note: "", wishlistItemId: null },
  ]);
  const [isCreating, setIsCreating] = useState(false);

  useEffect(() => {
    setPolls(initialPolls);
  }, [initialPolls]);

  function resetCreateDialog() {
    setQuestion("");
    setAllowMultiple(false);
    setClosesAtLocal("");
    setDraftOptions([
      { key: `opt-${Date.now()}-1`, title: "", note: "", wishlistItemId: null },
      { key: `opt-${Date.now()}-2`, title: "", note: "", wishlistItemId: null },
    ]);
  }

  function handleQuickAddWishlistOption(item: ItineraryItemWithVotes) {
    setDraftOptions((prev) => {
      if (prev.some((o) => o.wishlistItemId === item.id)) {
        return prev;
      }
      const emptyIndex = prev.findIndex((o) => o.title.trim().length === 0);
      const nextEntry: DraftPollOption = {
        key: `wish-${item.id}`,
        title: item.title,
        note: item.notes?.slice(0, 120) ?? "",
        wishlistItemId: item.id,
      };
      if (emptyIndex >= 0) {
        return prev.map((o, idx) => (idx === emptyIndex ? nextEntry : o));
      }
      if (prev.length >= 10) {
        toast.info("單一投票最多 10 個選項");
        return prev;
      }
      return [...prev, nextEntry];
    });
  }

  async function handleCreatePoll(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canEdit || isOffline) return;

    const trimmedQuestion = question.trim();
    const cleanedOptions = draftOptions
      .map((o) => ({
        title: o.title.trim(),
        note: o.note.trim() || null,
        wishlistItemId: o.wishlistItemId,
      }))
      .filter((o) => o.title.length > 0);

    if (!trimmedQuestion) {
      toast.error("請輸入投票問題");
      return;
    }
    if (cleanedOptions.length < 2) {
      toast.error("請至少填寫 2 個投票選項");
      return;
    }

    let closesAtIso: string | null = null;
    if (closesAtLocal.trim().length > 0) {
      const parsed = new Date(closesAtLocal);
      if (Number.isNaN(parsed.getTime())) {
        toast.error("截止時間格式無效");
        return;
      }
      closesAtIso = parsed.toISOString();
    }

    setIsCreating(true);
    try {
      const res = await fetch(`/api/trips/${tripId}/polls`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          question: trimmedQuestion,
          allowMultiple,
          closesAt: closesAtIso,
          options: cleanedOptions,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        data?: { poll: TripPollDetail };
        message?: string;
      };
      if (!res.ok || !json.ok || !json.data) {
        toast.error(json.message ?? "建立投票失敗");
        return;
      }

      setPolls((prev) => [json.data!.poll, ...prev]);
      toast.success("已發起多選一決策投票");
      setCreateOpen(false);
      resetCreateDialog();
      router.refresh();
    } catch {
      toast.error("建立投票時發生異常");
    } finally {
      setIsCreating(false);
    }
  }

  async function handleVote(pollId: string, optionId: string) {
    if (!canEdit || isOffline) return;
    setBusyPollId(pollId);
    try {
      const res = await fetch(`/api/trips/${tripId}/polls/${pollId}/vote`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ optionId }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        data?: { poll: TripPollDetail };
        message?: string;
      };
      if (!res.ok || !json.ok || !json.data) {
        toast.error(json.message ?? "投票失敗");
        return;
      }
      setPolls((prev) =>
        prev.map((p) => (p.id === pollId ? json.data!.poll : p)),
      );
      router.refresh();
    } catch {
      toast.error("送出投票時發生異常");
    } finally {
      setBusyPollId(null);
    }
  }

  async function handlePromote(poll: TripPollDetail) {
    if (!canEdit || isOffline) return;
    const defaultWinningOptionId =
      [...poll.options].sort((a, b) => b.voteCount - a.voteCount)[0]?.id ?? "";
    const optionId =
      selectedOptionByPollId[poll.id] ?? defaultWinningOptionId;
    const targetDay =
      selectedDayByPollId[poll.id] ?? days[0]?.id ?? "";

    if (!optionId) {
      toast.error("請選擇要採用排入的選項");
      return;
    }
    if (!targetDay) {
      toast.error("請選擇要排入的日期");
      return;
    }

    setBusyPollId(poll.id);
    try {
      const res = await fetch(`/api/trips/${tripId}/polls/${poll.id}/promote`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ optionId, targetDay }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        data?: {
          poll: TripPollDetail;
          item: Omit<ItineraryItemWithVotes, "voteCount" | "hasVoted">;
          dayNumber: number;
        };
        message?: string;
      };
      if (!res.ok || !json.ok || !json.data) {
        toast.error(json.message ?? "排入行程失敗");
        return;
      }

      setPolls((prev) =>
        prev.map((p) => (p.id === poll.id ? json.data!.poll : p)),
      );
      toast.success(
        `已採用「${json.data.item.title}」並排入 Day ${json.data.dayNumber}`,
      );
      onPromotedToDay?.(json.data.dayNumber, {
        ...json.data.item,
        voteCount: 0,
        hasVoted: false,
      });
      if (!onPromotedToDay) {
        router.refresh();
      }
    } catch {
      toast.error("採用投票選項時發生異常");
    } finally {
      setBusyPollId(null);
    }
  }

  async function handleClosePoll(pollId: string) {
    if (!canEdit || isOffline) return;
    setBusyPollId(pollId);
    try {
      const res = await fetch(`/api/trips/${tripId}/polls/${pollId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: "closed" }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        data?: { poll: TripPollDetail };
        message?: string;
      };
      if (!res.ok || !json.ok || !json.data) {
        toast.error(json.message ?? "結束投票失敗");
        return;
      }
      setPolls((prev) =>
        prev.map((p) => (p.id === pollId ? json.data!.poll : p)),
      );
      toast.success("已關閉此決策投票");
      router.refresh();
    } catch {
      toast.error("關閉投票時發生異常");
    } finally {
      setBusyPollId(null);
    }
  }

  async function handleDeletePoll(pollId: string) {
    if (!canEdit || isOffline) return;
    setBusyPollId(pollId);
    try {
      const res = await fetch(`/api/trips/${tripId}/polls/${pollId}`, {
        method: "DELETE",
      });
      const json = (await res.json()) as { ok?: boolean; message?: string };
      if (!res.ok || !json.ok) {
        toast.error(json.message ?? "刪除投票失敗");
        return;
      }
      setPolls((prev) => prev.filter((p) => p.id !== pollId));
      toast.success("已刪除決策投票");
      router.refresh();
    } catch {
      toast.error("刪除投票時發生異常");
    } finally {
      setBusyPollId(null);
    }
  }

  return (
    <>
      <Card
        data-testid="wishlist-polls-box"
        className="overflow-hidden border-border bg-card"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-secondary/45 px-4 py-2.5">
          <div className="flex items-center gap-2">
            <BarChart3 className="h-4 w-4 text-foreground" aria-hidden="true" />
            <span className="font-mono text-xs font-semibold tracking-wider text-foreground uppercase tabular-nums">
              DECISION POLLS · {polls.length}
            </span>
          </div>

          {canEdit && !isOffline ? (
            <Button
              type="button"
              size="sm"
              data-testid="create-poll-btn"
              onClick={() => setCreateOpen(true)}
              className="min-h-[44px] gap-1.5 px-3 text-xs"
            >
              <Plus className="h-3.5 w-3.5" aria-hidden="true" />
              <span>發起多選一投票</span>
            </Button>
          ) : null}
        </div>

        <div className="space-y-3 bg-surface p-3 sm:p-4">
          {polls.length === 0 ? (
            <p className="rounded-sm border border-dashed border-border bg-card px-3 py-4 text-center text-xs leading-relaxed text-muted-foreground">
              尚無群組決策投票。遇有「午餐選哪家」或「行程二選一」時，可從靈感池一鍵發起投票。
            </p>
          ) : (
            <div className="space-y-3">
              {polls.map((poll) => {
                const isBusy = busyPollId === poll.id;
                const isOpen = poll.status === "open" && !poll.isExpired;
                const countdown = formatDeadlineCountdown(poll.closesAt);
                const sortedOptionsByVotes = [...poll.options].sort(
                  (a, b) => b.voteCount - a.voteCount,
                );
                const defaultPromoteOptionId =
                  sortedOptionsByVotes[0]?.id ?? "";
                const selectedPromoteOptionId =
                  selectedOptionByPollId[poll.id] ?? defaultPromoteOptionId;
                const selectedPromoteDay =
                  selectedDayByPollId[poll.id] ?? days[0]?.id ?? "";

                return (
                  <div
                    key={poll.id}
                    data-testid={`poll-card-${poll.id}`}
                    className="space-y-2.5 rounded-md border border-border bg-card p-3"
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span
                            style={{
                              color:
                                poll.status === "resolved"
                                  ? "var(--stamp-lodging)"
                                  : isOpen
                                    ? "var(--stamp-flight)"
                                    : "var(--stamp-attraction)",
                              borderColor:
                                poll.status === "resolved"
                                  ? "color-mix(in srgb, var(--stamp-lodging) 45%, transparent)"
                                  : isOpen
                                    ? "color-mix(in srgb, var(--stamp-flight) 45%, transparent)"
                                    : "color-mix(in srgb, var(--stamp-attraction) 45%, transparent)",
                              backgroundColor:
                                poll.status === "resolved"
                                  ? "color-mix(in srgb, var(--stamp-lodging) 12%, transparent)"
                                  : isOpen
                                    ? "color-mix(in srgb, var(--stamp-flight) 12%, transparent)"
                                    : "color-mix(in srgb, var(--stamp-attraction) 12%, transparent)",
                            }}
                            className="rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-semibold"
                          >
                            {poll.status === "resolved"
                              ? "已採用排入"
                              : isOpen
                                ? "投票中"
                                : "已截止"}
                          </span>

                          <span className="rounded-sm border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground">
                            {poll.allowMultiple ? "複選" : "單選"}
                          </span>

                          {countdown ? (
                            <span className="inline-flex items-center gap-1 font-mono text-[10px] text-muted-foreground">
                              <Clock className="h-3 w-3" aria-hidden="true" />
                              <span>{countdown}</span>
                            </span>
                          ) : null}
                        </div>

                        <h4 className="break-words text-sm font-semibold text-foreground">
                          {poll.question}
                        </h4>
                        <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                          由 {poll.createdByName} 發起 · 共 {poll.totalVotes} 票
                        </p>
                      </div>

                      {canEdit && !isOffline ? (
                        <div className="flex shrink-0 items-center gap-1">
                          {isOpen ? (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              disabled={isBusy}
                              onClick={() => handleClosePoll(poll.id)}
                              className="min-h-[44px] bg-surface px-2.5 text-xs text-muted-foreground"
                            >
                              <XCircle
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                              <span>結束</span>
                            </Button>
                          ) : null}
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            disabled={isBusy}
                            aria-label={`刪除投票 ${poll.question}`}
                            onClick={() => handleDeletePoll(poll.id)}
                            className="h-11 w-11 text-destructive hover:text-destructive"
                          >
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          </Button>
                        </div>
                      ) : null}
                    </div>

                    {/* Poll Options */}
                    <div className="space-y-1.5">
                      {poll.options.map((opt) => {
                        const pct =
                          poll.totalVotes > 0
                            ? Math.round((opt.voteCount / poll.totalVotes) * 100)
                            : 0;
                        const isPromotedOption =
                          poll.promotedOptionId === opt.id;

                        return (
                          <button
                            key={opt.id}
                            type="button"
                            disabled={!canEdit || isOffline || !isOpen || isBusy}
                            data-testid={`poll-option-btn-${opt.id}`}
                            onClick={() => handleVote(poll.id, opt.id)}
                            className={cn(
                              "relative flex min-h-[44px] w-full items-center justify-between gap-2 overflow-hidden rounded-sm border px-3 py-2 text-left transition-colors",
                              opt.hasVoted
                                ? "border-[color:var(--stamp-flight)] bg-surface"
                                : "border-border bg-surface hover:border-foreground/50",
                              (!canEdit || isOffline || !isOpen) &&
                                "cursor-default",
                            )}
                          >
                            <span
                              aria-hidden="true"
                              style={{
                                width: `${pct}%`,
                                backgroundColor: isPromotedOption
                                  ? "color-mix(in srgb, var(--stamp-lodging) 18%, transparent)"
                                  : "color-mix(in srgb, var(--stamp-flight) 14%, transparent)",
                              }}
                              className="pointer-events-none absolute inset-y-0 left-0 transition-[width]"
                            />

                            <span className="relative z-10 flex min-w-0 flex-1 items-center gap-2">
                              <span
                                className={cn(
                                  "inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-sm border font-mono text-[10px]",
                                  opt.hasVoted
                                    ? "border-[color:var(--stamp-flight)] bg-[color:var(--stamp-flight)] text-background"
                                    : "border-border bg-card text-transparent",
                                )}
                              >
                                <Check className="h-3 w-3" aria-hidden="true" />
                              </span>
                              <span className="min-w-0">
                                <span className="block break-words text-xs font-medium text-foreground">
                                  {opt.title}
                                  {isPromotedOption ? (
                                    <span className="ml-1.5 font-mono text-[10px] text-[color:var(--stamp-lodging)]">
                                      [已排入行程]
                                    </span>
                                  ) : null}
                                </span>
                                {opt.note ? (
                                  <span className="block break-words text-[11px] text-muted-foreground">
                                    {opt.note}
                                  </span>
                                ) : null}
                              </span>
                            </span>

                            <span className="relative z-10 shrink-0 font-mono text-xs font-semibold text-foreground tabular-nums">
                              {opt.voteCount} 票 ({pct}%)
                            </span>
                          </button>
                        );
                      })}
                    </div>

                    {/* Promote Winning Option to Day */}
                    {canEdit &&
                    !isOffline &&
                    poll.status === "open" &&
                    days.length > 0 ? (
                      <div className="flex flex-wrap items-center gap-2 border-t border-dashed border-border pt-2.5">
                        <Select
                          disabled={isBusy}
                          value={selectedPromoteOptionId}
                          onValueChange={(value) =>
                            setSelectedOptionByPollId((prev) => ({
                              ...prev,
                              [poll.id]: value,
                            }))
                          }
                        >
                          <SelectTrigger
                            aria-label="選擇採用選項"
                            className="min-h-[44px] min-w-[140px] flex-1 bg-surface text-xs"
                          >
                            <SelectValue placeholder="選擇選項" />
                          </SelectTrigger>
                          <SelectContent>
                            {poll.options.map((opt) => (
                              <SelectItem key={opt.id} value={opt.id}>
                                {opt.title}（{opt.voteCount} 票）
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>

                        <Select
                          disabled={isBusy}
                          value={selectedPromoteDay}
                          onValueChange={(value) =>
                            setSelectedDayByPollId((prev) => ({
                              ...prev,
                              [poll.id]: value,
                            }))
                          }
                        >
                          <SelectTrigger
                            data-testid={`poll-promote-day-select-${poll.id}`}
                            aria-label="選擇排入天數"
                            className="min-h-[44px] w-auto min-w-[130px] bg-surface text-xs"
                          >
                            <SelectValue placeholder="排入天數" />
                          </SelectTrigger>
                          <SelectContent>
                            {days.map((day) => (
                              <SelectItem key={day.id} value={day.id}>
                                DAY {String(day.dayNumber).padStart(2, "0")}（
                                {addDaysToIsoDate(
                                  tripStartDate,
                                  day.dayNumber - 1,
                                )}
                                ）
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>

                        <Button
                          type="button"
                          size="sm"
                          disabled={isBusy}
                          data-testid={`poll-promote-btn-${poll.id}`}
                          onClick={() => handlePromote(poll)}
                          className="min-h-[44px] gap-1.5 px-3 text-xs"
                        >
                          {isBusy ? (
                            <Loader2
                              className="h-3.5 w-3.5 animate-spin"
                              aria-hidden="true"
                            />
                          ) : (
                            <CalendarCheck
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                          )}
                          <span>採用並排入行程</span>
                        </Button>
                      </div>
                    ) : null}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </Card>

      <Dialog
        open={createOpen}
        onOpenChange={(open) => {
          setCreateOpen(open);
          if (!open) {
            resetCreateDialog();
          }
        }}
      >
        <DialogContent
          data-testid="create-poll-dialog"
          className="max-h-[90vh] overflow-y-auto bg-card sm:max-w-lg"
        >
          <DialogHeader>
            <DialogTitle>發起靈感池決策投票</DialogTitle>
            <DialogDescription>
              讓旅伴針對多個候選地點快速投票表決，決定後可一鍵排入指定日期。
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreatePoll} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="poll-question-input">投票問題</Label>
              <Input
                id="poll-question-input"
                data-testid="poll-question-input"
                type="text"
                maxLength={200}
                placeholder="例如：Day 2 午餐想吃哪一家？"
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                className="bg-surface"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-border bg-surface px-3 py-2">
              <div className="flex items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant={allowMultiple ? "default" : "outline"}
                  onClick={() => setAllowMultiple((prev) => !prev)}
                  className="min-h-[44px] text-xs"
                >
                  {allowMultiple ? "已開啟：允許複選" : "目前：限單選"}
                </Button>
              </div>

              <div className="flex items-center gap-2">
                <Label
                  htmlFor="poll-closes-at-input"
                  className="font-mono text-xs text-muted-foreground"
                >
                  截止時間
                </Label>
                <Input
                  id="poll-closes-at-input"
                  type="datetime-local"
                  value={closesAtLocal}
                  onChange={(e) => setClosesAtLocal(e.target.value)}
                  className="h-10 w-auto bg-card text-xs"
                />
              </div>
            </div>

            {wishlistItems.length > 0 ? (
              <div className="space-y-1.5">
                <p className="font-mono text-xs text-muted-foreground">
                  從現有靈感池快速帶入選項：
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {wishlistItems.slice(0, 8).map((item) => (
                    <Button
                      key={item.id}
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleQuickAddWishlistOption(item)}
                      className="min-h-[36px] bg-surface px-2.5 text-xs"
                    >
                      <Plus className="h-3 w-3" aria-hidden="true" />
                      <span className="max-w-[160px] truncate">
                        {item.title}
                      </span>
                    </Button>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <Label>投票選項（至少 2 項）</Label>
                {draftOptions.length < 10 ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    onClick={() =>
                      setDraftOptions((prev) => [
                        ...prev,
                        {
                          key: `opt-${Date.now()}-${prev.length + 1}`,
                          title: "",
                          note: "",
                          wishlistItemId: null,
                        },
                      ])
                    }
                    className="min-h-[36px] bg-surface text-xs"
                  >
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    <span>增加選項</span>
                  </Button>
                ) : null}
              </div>

              <div className="space-y-2">
                {draftOptions.map((opt, idx) => (
                  <div key={opt.key} className="flex items-center gap-2">
                    <Input
                      type="text"
                      maxLength={120}
                      data-testid={`poll-option-input-${idx}`}
                      placeholder={`選項 ${idx + 1}`}
                      value={opt.title}
                      onChange={(e) => {
                        const nextTitle = e.target.value;
                        setDraftOptions((prev) =>
                          prev.map((row, rowIdx) =>
                            rowIdx === idx
                              ? { ...row, title: nextTitle }
                              : row,
                          ),
                        );
                      }}
                      className="bg-surface text-sm"
                    />
                    {draftOptions.length > 2 ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        aria-label={`移除選項 ${idx + 1}`}
                        onClick={() =>
                          setDraftOptions((prev) =>
                            prev.filter((_, rowIdx) => rowIdx !== idx),
                          )
                        }
                        className="h-10 w-10 shrink-0 text-destructive"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    ) : null}
                  </div>
                ))}
              </div>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateOpen(false)}
                className="min-h-[44px] bg-surface"
              >
                取消
              </Button>
              <Button
                type="submit"
                disabled={isCreating}
                data-testid="poll-submit-btn"
                className="min-h-[44px] gap-1.5"
              >
                {isCreating ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : null}
                <span>發起投票</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
