"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Copy,
  ExternalLink,
  Link2,
  Lock,
  Pencil,
  Plus,
  QrCode,
  Ticket,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { deleteTicketAction } from "@/actions/tickets";
import { TicketCheckinDialog } from "@/components/tickets/ticket-checkin-dialog";
import { TicketDialog } from "@/components/tickets/ticket-dialog";
import { Button } from "@/components/ui/button";
import { useOnlineStatus } from "@/hooks/use-online-status";
import { Card } from "@/components/ui/card";
import {
  TICKET_TYPE_META,
  TICKET_TYPES,
  type TicketTypeValue,
} from "@/lib/constants";
import { isSafeHttpUrl } from "@/lib/maps";
import { resolveTicketCheckinCode } from "@/lib/qr-matrix";
import { cn } from "@/lib/utils";
import type { TicketDetail, TripTicketsOverview } from "@/services/tickets";

interface TripTicketsWorkspaceProps {
  overview: TripTicketsOverview;
}

type TicketFilterMode = "all" | "private" | TicketTypeValue;

export function TripTicketsWorkspace({ overview }: TripTicketsWorkspaceProps) {
  const router = useRouter();
  const isOnline = useOnlineStatus();
  const [filterMode, setFilterMode] = useState<TicketFilterMode>("all");
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingTicket, setEditingTicket] = useState<TicketDetail | null>(null);
  const [checkinTicket, setCheckinTicket] = useState<TicketDetail | null>(null);
  const [busyTicketId, setBusyTicketId] = useState<string | null>(null);

  const canEdit = overview.role === "owner" || overview.role === "editor";
  const canMutateOnline = canEdit && isOnline;

  const privateCount = useMemo(
    () => overview.tickets.filter((t) => t.visibility === "private").length,
    [overview.tickets],
  );

  const filteredTickets = useMemo(() => {
    if (filterMode === "all") {
      return overview.tickets;
    }
    if (filterMode === "private") {
      return overview.tickets.filter((t) => t.visibility === "private");
    }
    return overview.tickets.filter((t) => t.ticketType === filterMode);
  }, [overview.tickets, filterMode]);

  function openCreateDialog() {
    if (!canMutateOnline) {
      toast.error("目前為離線模式，無法新增票證。");
      return;
    }
    setEditingTicket(null);
    setDialogOpen(true);
  }

  function openEditDialog(ticket: TicketDetail) {
    if (!canMutateOnline) {
      toast.error("目前為離線模式，無法編輯票證。");
      return;
    }
    setEditingTicket(ticket);
    setDialogOpen(true);
  }

  async function handleCopyPnr(pnr: string) {
    try {
      await navigator.clipboard.writeText(pnr);
      toast.success(`已複製訂位代號 ${pnr}`);
    } catch {
      toast.error("無法存取剪貼簿，請手動複製。");
    }
  }

  async function handleDeleteTicket(ticket: TicketDetail) {
    if (!canMutateOnline) {
      toast.error("目前為離線模式，無法刪除票證。");
      return;
    }
    setBusyTicketId(ticket.id);
    try {
      const result = await deleteTicketAction(overview.trip.id, ticket.id);
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      toast.success(`已刪除「${ticket.title}」`);
      router.refresh();
    } catch {
      toast.error("刪除票證時發生異常，請稍後再試。");
    } finally {
      setBusyTicketId(null);
    }
  }

  return (
    <>
      <div className="space-y-4">
        {/* Top Controls Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <Button
              type="button"
              size="sm"
              variant={filterMode === "all" ? "default" : "outline"}
              onClick={() => setFilterMode("all")}
              className={cn(
                "h-7 px-2.5 text-xs tabular-nums",
                filterMode !== "all" && "bg-surface",
              )}
            >
              全部（{overview.tickets.length}）
            </Button>

            {TICKET_TYPES.map((type) => {
              const count = overview.tickets.filter(
                (t) => t.ticketType === type,
              ).length;
              if (count === 0) {
                return null;
              }
              return (
                <Button
                  key={type}
                  type="button"
                  size="sm"
                  variant={filterMode === type ? "default" : "outline"}
                  onClick={() => setFilterMode(type)}
                  className={cn(
                    "h-7 px-2.5 text-xs tabular-nums",
                    filterMode !== type && "bg-surface",
                  )}
                >
                  {TICKET_TYPE_META[type].label}（{count}）
                </Button>
              );
            })}

            {privateCount > 0 ? (
              <Button
                type="button"
                size="sm"
                variant={filterMode === "private" ? "default" : "outline"}
                onClick={() => setFilterMode("private")}
                className={cn(
                  "h-7 gap-1 px-2.5 text-xs tabular-nums",
                  filterMode !== "private" && "bg-surface",
                )}
              >
                <Lock className="h-3 w-3" aria-hidden="true" />
                <span>私人（{privateCount}）</span>
              </Button>
            ) : null}
          </div>

          {canEdit ? (
            <Button
              type="button"
              size="sm"
              disabled={!isOnline}
              onClick={openCreateDialog}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>新增票證</span>
            </Button>
          ) : null}
        </div>

        {/* Ticket Stub List */}
        {filteredTickets.length === 0 ? (
          <Card className="border-dashed border-border bg-card p-8 text-center">
            <Ticket
              className="mx-auto mb-2 h-6 w-6 text-muted-foreground"
              aria-hidden="true"
            />
            <p className="text-sm font-medium text-foreground">
              {overview.tickets.length === 0
                ? "票證庫目前為空"
                : "此篩選分類目前沒有票證"}
            </p>
            <p className="mt-1 text-xs leading-relaxed text-muted-foreground">
              {canEdit
                ? "可新增航班登機證、新幹線車票、住宿確認單、門票或私人旅遊保險，報到時一鍵全屏出示。"
                : "目前為唯讀檢視，可待擁有者或編輯者新增旅程共享憑證。"}
            </p>
          </Card>
        ) : (
          <div className="space-y-3">
            {filteredTickets.map((ticket) => {
              const typeMeta = TICKET_TYPE_META[ticket.ticketType];
              const isBusy = busyTicketId === ticket.id;
              const checkinCode = resolveTicketCheckinCode({
                qrPayload: ticket.qrPayload,
                bookingReference: ticket.bookingReference,
              });
              const safeVoucherUrl =
                ticket.voucherUrl && isSafeHttpUrl(ticket.voucherUrl)
                  ? ticket.voucherUrl
                  : null;

              return (
                <article
                  key={ticket.id}
                  className="flex overflow-hidden rounded-md border border-border bg-surface"
                >
                  {/* Left Monospace Date/Time Stub */}
                  <div className="flex w-[84px] shrink-0 flex-col justify-between bg-card px-2 py-3 text-center sm:w-24">
                    <div>
                      <span className="block font-mono text-xs font-semibold text-foreground tabular-nums">
                        {ticket.eventDate ? ticket.eventDate.slice(5) : "備用"}
                      </span>
                      <span className="mt-0.5 block font-mono text-[11px] text-muted-foreground tabular-nums">
                        {ticket.eventTime || (ticket.eventDate ? ticket.eventDate.slice(0, 4) : "無時間")}
                      </span>
                    </div>

                    <div className="border-t border-dashed border-border pt-2">
                      <span className="block font-mono text-[10px] font-medium text-muted-foreground">
                        {ticket.visibility === "private" ? "僅自己" : "共享"}
                      </span>
                    </div>
                  </div>

                  {/* Right Boarding Stub Details */}
                  <div className="min-w-0 flex-1 space-y-3 border-l border-dashed border-border p-3.5 sm:p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            style={{
                              color: typeMeta.cssVar,
                              borderColor: typeMeta.cssVar,
                              backgroundColor: `color-mix(in srgb, ${typeMeta.cssVar} 14%, transparent)`,
                            }}
                            className="inline-flex shrink-0 items-center rounded-sm border px-2 py-0.5 text-xs font-medium"
                          >
                            {typeMeta.label}
                          </span>

                          {ticket.visibility === "private" ? (
                            <span
                              style={{
                                color: "var(--stamp-shopping)",
                                borderColor:
                                  "color-mix(in srgb, var(--stamp-shopping) 50%, transparent)",
                                backgroundColor:
                                  "color-mix(in srgb, var(--stamp-shopping) 12%, transparent)",
                              }}
                              className="inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-medium"
                            >
                              <Lock className="h-2.5 w-2.5" aria-hidden="true" />
                              私人
                            </span>
                          ) : null}

                          <h3 className="break-words text-sm font-semibold text-foreground sm:text-base">
                            {ticket.title}
                          </h3>
                        </div>

                        {ticket.provider ? (
                          <p className="text-xs text-muted-foreground">
                            供應商：{ticket.provider}
                          </p>
                        ) : null}

                        {ticket.itineraryItemTitle ? (
                          <p className="inline-flex items-center gap-1 font-mono text-[11px] text-muted-foreground">
                            <Link2
                              className="h-3 w-3 shrink-0"
                              aria-hidden="true"
                            />
                            <span className="truncate">
                              連動行程：{ticket.itineraryItemTitle}
                            </span>
                          </p>
                        ) : null}
                      </div>

                      {ticket.bookingReference ? (
                        <div className="flex shrink-0 items-center gap-1.5 rounded-sm border border-border bg-card px-2.5 py-1.5">
                          <span className="font-mono text-xs font-bold tracking-wider text-foreground">
                            {ticket.bookingReference}
                          </span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon"
                            aria-label={`複製 ${ticket.title} 訂位代號`}
                            onClick={() =>
                              handleCopyPnr(ticket.bookingReference!)
                            }
                            className="h-6 w-6"
                          >
                            <Copy className="h-3 w-3" aria-hidden="true" />
                          </Button>
                        </div>
                      ) : null}
                    </div>

                    {ticket.holderName || ticket.seatOrRefDetail ? (
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                        {ticket.holderName ? (
                          <span>
                            持有人：
                            <strong className="font-medium text-foreground">
                              {ticket.holderName}
                            </strong>
                          </span>
                        ) : null}
                        {ticket.seatOrRefDetail ? (
                          <span className="font-mono text-[11px]">
                            明細：{ticket.seatOrRefDetail}
                          </span>
                        ) : null}
                      </div>
                    ) : null}

                    {ticket.notes ? (
                      <p className="break-words rounded-sm border border-border/70 bg-card px-2.5 py-1.5 text-xs leading-relaxed text-muted-foreground">
                        {ticket.notes}
                      </p>
                    ) : null}

                    {/* Action Bar */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                      {checkinCode ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          onClick={() => setCheckinTicket(ticket)}
                          className="h-7 gap-1.5 bg-card px-2.5 text-xs"
                        >
                          <QrCode className="h-3 w-3" aria-hidden="true" />
                          <span>出示票證／QR</span>
                        </Button>
                      ) : null}

                      {safeVoucherUrl ? (
                        <Button
                          asChild
                          variant="outline"
                          size="sm"
                          className="h-7 bg-card px-2.5 text-xs"
                        >
                          <a
                            href={safeVoucherUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                          >
                            <ExternalLink
                              className="h-3 w-3"
                              aria-hidden="true"
                            />
                            <span>開啟外部憑證</span>
                          </a>
                        </Button>
                      ) : null}

                      {canEdit ? (
                        <>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={isBusy || !isOnline}
                            onClick={() => openEditDialog(ticket)}
                            className="h-7 px-2 text-xs text-muted-foreground"
                          >
                            <Pencil className="h-3 w-3" aria-hidden="true" />
                            <span>編輯</span>
                          </Button>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={isBusy || !isOnline}
                            onClick={() => handleDeleteTicket(ticket)}
                            className="h-7 px-2 text-xs text-destructive hover:text-destructive"
                          >
                            <Trash2 className="h-3 w-3" aria-hidden="true" />
                            <span>刪除</span>
                          </Button>
                        </>
                      ) : null}
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      <TicketDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        tripId={overview.trip.id}
        currentUserId={overview.currentUserId}
        itineraryItems={overview.itineraryItems}
        editingTicket={editingTicket}
        onSaved={() => router.refresh()}
      />

      {checkinTicket ? (
        <TicketCheckinDialog
          open={Boolean(checkinTicket)}
          onOpenChange={(nextOpen) => {
            if (!nextOpen) {
              setCheckinTicket(null);
            }
          }}
          ticket={checkinTicket}
          destination={overview.trip.destination}
        />
      ) : null}
    </>
  );
}
