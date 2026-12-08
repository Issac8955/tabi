"use client";

import { useState } from "react";
import {
  Bookmark,
  Copy,
  ExternalLink,
  Phone,
  ShieldAlert,
  Ticket,
  UtensilsCrossed,
} from "lucide-react";
import { toast } from "sonner";
import { TicketCheckinDialog } from "@/components/tickets/ticket-checkin-dialog";
import { TicketPassCard } from "@/components/tickets/ticket-pass-card";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import type { EmergencyInfo, QuickLinkItem } from "@/db/schema";
import { buildSafeTelHref } from "@/lib/itinerary-ops";
import { isSafeHttpUrl } from "@/lib/maps";
import type { PublicSharedTicket } from "@/services/public-share";

interface PublicShareEmergencyTicketsProps {
  destination: string;
  emergencyInfo: EmergencyInfo | null;
  quickLinks: QuickLinkItem[];
  sharedTickets: PublicSharedTicket[];
}

export function PublicShareEmergencyTickets({
  destination,
  emergencyInfo,
  quickLinks,
  sharedTickets,
}: PublicShareEmergencyTicketsProps) {
  const [checkinTicket, setCheckinTicket] = useState<PublicSharedTicket | null>(
    null,
  );

  const hasEmergencyInfo = Boolean(
    emergencyInfo?.insurancePolicyNumber ||
      emergencyInfo?.insurance24hHotline ||
      emergencyInfo?.localMedicalPhone ||
      emergencyInfo?.localPolicePhone ||
      emergencyInfo?.consulatePhone ||
      emergencyInfo?.dietaryRestrictionsNote,
  );

  const safeQuickLinks = quickLinks.filter((link) => isSafeHttpUrl(link.url));

  if (
    !hasEmergencyInfo &&
    safeQuickLinks.length === 0 &&
    sharedTickets.length === 0
  ) {
    return null;
  }

  const phoneItems = [
    { label: "24h 保險熱線", value: emergencyInfo?.insurance24hHotline ?? null },
    { label: "當地醫療", value: emergencyInfo?.localMedicalPhone ?? null },
    { label: "當地報警", value: emergencyInfo?.localPolicePhone ?? null },
    { label: "領事館", value: emergencyInfo?.consulatePhone ?? null },
  ] as const;

  async function handleCopyPolicy(policy: string) {
    try {
      await navigator.clipboard.writeText(policy);
      toast.success(`已複製保險單號 ${policy}`);
    } catch {
      toast.error("無法存取剪貼簿，請手動複製。");
    }
  }

  return (
    <section className="space-y-4" aria-label="公開行程緊急資訊與共享票證">
      {hasEmergencyInfo || safeQuickLinks.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {hasEmergencyInfo ? (
            <Card className="overflow-hidden border-border bg-card">
              <div className="flex items-center gap-2 border-b border-border bg-secondary/45 px-4 py-2.5">
                <ShieldAlert
                  className="h-4 w-4 text-[color:var(--stamp-food)]"
                  aria-hidden="true"
                />
                <span className="font-mono text-xs font-semibold tracking-wider uppercase">
                  EMERGENCY CARD · 緊急小卡
                </span>
              </div>

              <div className="space-y-3 bg-surface p-4 text-xs">
                {emergencyInfo?.insurancePolicyNumber ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-border bg-card px-3 py-2">
                    <span className="font-mono font-semibold text-foreground">
                      保單：{emergencyInfo.insurancePolicyNumber}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        handleCopyPolicy(emergencyInfo.insurancePolicyNumber!)
                      }
                      className="h-6 px-2 text-xs"
                    >
                      <Copy className="h-3 w-3" aria-hidden="true" />
                      <span>複製</span>
                    </Button>
                  </div>
                ) : null}

                <div className="flex flex-wrap gap-2">
                  {phoneItems.map((entry) => {
                    if (!entry.value) return null;
                    const telHref = buildSafeTelHref(entry.value);
                    if (!telHref) return null;
                    return (
                      <Button
                        key={entry.label}
                        asChild
                        variant="outline"
                        size="sm"
                        className="h-8 gap-1.5 bg-card px-2.5 text-xs"
                      >
                        <a href={telHref}>
                          <Phone className="h-3 w-3" aria-hidden="true" />
                          <span>
                            {entry.label}：{entry.value}
                          </span>
                        </a>
                      </Button>
                    );
                  })}
                </div>

                {emergencyInfo?.dietaryRestrictionsNote ? (
                  <div className="rounded-sm border border-border bg-card px-3 py-2">
                    <span className="mb-1 inline-flex items-center gap-1 font-semibold text-foreground">
                      <UtensilsCrossed
                        className="h-3 w-3 text-[color:var(--stamp-food)]"
                        aria-hidden="true"
                      />
                      飲食忌口／過敏備忘
                    </span>
                    <p className="break-words leading-relaxed text-muted-foreground">
                      {emergencyInfo.dietaryRestrictionsNote}
                    </p>
                  </div>
                ) : null}
              </div>
            </Card>
          ) : null}

          {safeQuickLinks.length > 0 ? (
            <Card className="overflow-hidden border-border bg-card">
              <div className="flex items-center gap-2 border-b border-border bg-secondary/45 px-4 py-2.5">
                <Bookmark className="h-4 w-4 text-foreground" aria-hidden="true" />
                <span className="font-mono text-xs font-semibold tracking-wider uppercase">
                  QUICK LINKS · 常用連結
                </span>
              </div>

              <div className="space-y-2 bg-surface p-4">
                {safeQuickLinks.map((link) => (
                  <a
                    key={link.id}
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-2 rounded-sm border border-border bg-card px-3 py-2 text-xs transition-colors hover:border-foreground"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-foreground">
                        {link.title}
                      </p>
                      {link.note ? (
                        <p className="truncate text-[11px] text-muted-foreground">
                          {link.note}
                        </p>
                      ) : null}
                    </div>
                    <ExternalLink
                      className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                  </a>
                ))}
              </div>
            </Card>
          ) : null}
        </div>
      ) : null}

      {sharedTickets.length > 0 ? (
        <div className="space-y-2.5">
          <div className="flex items-center gap-2">
            <Ticket className="h-4 w-4 text-foreground" aria-hidden="true" />
            <h2 className="font-mono text-xs font-semibold tracking-wider text-muted-foreground uppercase">
              SHARED TEAM PASSES · 團隊共享票證（唯讀 {sharedTickets.length} 張）
            </h2>
          </div>

          <div className="space-y-3">
            {sharedTickets.map((ticket) => (
              <TicketPassCard
                key={ticket.id}
                ticket={ticket}
                canEdit={false}
                onShowCheckin={() => setCheckinTicket(ticket)}
              />
            ))}
          </div>
        </div>
      ) : null}

      {checkinTicket ? (
        <TicketCheckinDialog
          open={Boolean(checkinTicket)}
          onOpenChange={(open) => {
            if (!open) setCheckinTicket(null);
          }}
          ticket={checkinTicket}
          destination={destination}
        />
      ) : null}
    </section>
  );
}
