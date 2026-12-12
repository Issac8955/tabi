"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Lock, Plus, Ticket } from "lucide-react";
import { toast } from "sonner";
import { deleteTicketAction } from "@/actions/tickets";
import { TicketCheckinDialog } from "@/components/tickets/ticket-checkin-dialog";
import { TicketDialog } from "@/components/tickets/ticket-dialog";
import { TicketPassCard } from "@/components/tickets/ticket-pass-card";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { useOnlineStatus } from "@/hooks/use-online-status";
import {
  TICKET_TYPE_META,
  TICKET_TYPES,
  type TicketTypeValue,
} from "@/lib/constants";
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

  const isArchived = Boolean(overview.trip.archivedAt);
  const canEdit =
    !isArchived && (overview.role === "owner" || overview.role === "editor");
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
            {filteredTickets.map((ticket) => (
              <TicketPassCard
                key={ticket.id}
                ticket={ticket}
                canEdit={canEdit}
                isBusy={busyTicketId === ticket.id}
                isOnline={isOnline}
                onShowCheckin={() => setCheckinTicket(ticket)}
                onEdit={() => openEditDialog(ticket)}
                onDelete={() => handleDeleteTicket(ticket)}
              />
            ))}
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
