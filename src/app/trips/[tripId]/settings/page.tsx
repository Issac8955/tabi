import { notFound, redirect } from "next/navigation";
import { CopyPlus, Globe, Settings, Users } from "lucide-react";
import { TripInvitationsPanel } from "@/components/collaboration/trip-invitations-panel";
import { TripMembersPanel } from "@/components/collaboration/trip-members-panel";
import { FxBudgetSettingsCard } from "@/components/expenses/fx-budget-settings-card";
import { TripPublicSharePanel } from "@/components/share/trip-public-share-panel";
import { CloneTripDialog } from "@/components/trips/clone-trip-dialog";
import { DeleteTripCard } from "@/components/trips/delete-trip-card";
import { TripArchiveCard } from "@/components/trips/trip-archive-card";
import { TripJsonBackupCard } from "@/components/trips/trip-json-backup-card";
import { TripRoleBadge } from "@/components/trips/trip-role-badge";
import { TripSettingsForm } from "@/components/trips/trip-settings-form";
import { Card } from "@/components/ui/card";
import { getServerSession } from "@/lib/auth-session";
import { resolveSafeNextPath } from "@/lib/safe-redirect";
import {
  listTripInvitations,
  listTripMembers,
} from "@/services/collaboration";
import { AppError } from "@/services/errors";
import { getTripFxRates } from "@/services/fx";
import { getTripPublicShareStatus } from "@/services/public-share";
import { getTripWithDays } from "@/services/trips";

export const dynamic = "force-dynamic";

interface TripSettingsPageProps {
  params: Promise<{ tripId: string }>;
}

export default async function TripSettingsPage({
  params,
}: TripSettingsPageProps) {
  const { tripId } = await params;
  const session = await getServerSession();
  if (!session) {
    const safeNext = resolveSafeNextPath(`/trips/${tripId}/settings`);
    redirect(`/?next=${encodeURIComponent(safeNext)}`);
  }

  let data;
  try {
    data = await getTripWithDays(session.user.id, tripId);
  } catch (error) {
    if (error instanceof AppError && error.code === "NOT_FOUND") {
      notFound();
    }
    throw error;
  }

  const { trip, days, role, scheduledCountByDayNumber } = data;
  const isArchived = Boolean(trip.archivedAt);
  const canEdit = !isArchived && (role === "owner" || role === "editor");
  const isOwner = role === "owner";

  const [members, invitations, shareStatus, fxInfo] = await Promise.all([
    listTripMembers(session.user.id, tripId),
    isOwner ? listTripInvitations(session.user.id, tripId) : Promise.resolve([]),
    isOwner
      ? getTripPublicShareStatus(session.user.id, tripId)
      : Promise.resolve({ activeShare: null }),
    getTripFxRates(session.user.id, tripId),
  ]);

  return (
    <main className="mx-auto w-full max-w-2xl space-y-6 px-4 py-6">
      {/* Trip Metadata & Date Adjustment */}
      <Card className="overflow-hidden border-border bg-card">
        <div className="flex items-center justify-between gap-3 border-b border-border bg-secondary/50 px-5 py-3">
          <div className="flex items-center gap-2">
            <Settings className="h-4 w-4 text-foreground" aria-hidden="true" />
            <span className="font-mono text-xs font-semibold tracking-widest uppercase">
              TRIP SETTINGS
            </span>
          </div>
          <TripRoleBadge role={role} />
        </div>

        <div className="space-y-4 bg-surface p-6">
          <div className="space-y-1">
            <h1 className="text-lg font-bold tracking-tight text-foreground">
              {trip.title}
            </h1>
            <p className="text-xs text-muted-foreground">
              調整旅程日期時，既有各日行程將隨天數自動平移；縮短天數時，多餘天數內的項目將安全保留於「靈感清單」。
            </p>
          </div>

          <TripSettingsForm
            tripId={trip.id}
            initialVersion={trip.version}
            initialValues={{
              title: trip.title,
              destination: trip.destination,
              startDate: trip.startDate,
              endDate: trip.endDate,
              timezone: trip.timezone,
              baseCurrency: trip.baseCurrency,
              centerLat: trip.centerLat !== null ? String(trip.centerLat) : "",
              centerLng: trip.centerLng !== null ? String(trip.centerLng) : "",
            }}
            canEdit={canEdit}
            scheduledCountByDayNumber={scheduledCountByDayNumber}
          />
        </div>
      </Card>

      {/* Trip Budget Limit & Locked FX Rates */}
      <FxBudgetSettingsCard
        tripId={trip.id}
        baseCurrency={trip.baseCurrency}
        initialBudgetLimitMinor={trip.budgetLimitMinor}
        lockedFxRates={fxInfo.lockedRates}
        liveFx={{
          date: fxInfo.liveDate,
          ratesToBase: fxInfo.liveRatesToBase,
          unavailable: fxInfo.liveUnavailable,
        }}
        canEdit={canEdit}
      />

      {/* Passengers & Access Control (RBAC + Invitations) */}
      <Card className="overflow-hidden border-border bg-card">
        <div className="flex items-center justify-between gap-3 border-b border-border bg-secondary/50 px-5 py-3">
          <div className="flex items-center gap-2">
            <Users className="h-4 w-4 text-foreground" aria-hidden="true" />
            <span className="font-mono text-xs font-semibold tracking-widest uppercase">
              PASSENGERS &amp; ACCESS
            </span>
          </div>
          <span className="font-mono text-xs text-muted-foreground tabular-nums">
            {members.length} 位旅伴
          </span>
        </div>

        <div className="space-y-4 bg-surface p-6">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-foreground">
              旅伴與權限管理
            </h2>
            <p className="text-xs text-muted-foreground">
              {isOwner
                ? "你可以邀請新旅伴加入、調整編輯或檢視權限，或移除成員。"
                : "可檢視共同參與此旅程的旅伴名單，或隨時退出此旅程。"}
            </p>
          </div>

          <TripMembersPanel
            tripId={trip.id}
            currentUserId={session.user.id}
            isOwner={isOwner}
            isArchived={isArchived}
            members={members}
          />

          {isOwner ? (
            <TripInvitationsPanel
              tripId={trip.id}
              isArchived={isArchived}
              invitations={invitations}
            />
          ) : null}
        </div>
      </Card>

      {/* Read-Only Public Share & Template Clone (Owner Only) */}
      {isOwner ? (
        <Card className="overflow-hidden border-border bg-card">
          <div className="flex items-center justify-between gap-3 border-b border-border bg-secondary/50 px-5 py-3">
            <div className="flex items-center gap-2">
              <Globe className="h-4 w-4 text-foreground" aria-hidden="true" />
              <span className="font-mono text-xs font-semibold tracking-widest uppercase">
                PUBLIC TEMPLATE SHARE
              </span>
            </div>
            <span className="font-mono text-xs text-muted-foreground">
              僅擁有者可管理
            </span>
          </div>

          <div className="space-y-4 bg-surface p-6">
            <div className="space-y-1">
              <h2 className="text-base font-semibold text-foreground">
                唯讀公開行程分享與範本複製
              </h2>
              <p className="text-xs text-muted-foreground">
                將此行程以唯讀範本形式分享給朋友，對方登入後可選擇自己的出發日期一鍵複製成全新行程。
              </p>
            </div>

            <TripPublicSharePanel
              tripId={trip.id}
              isArchived={isArchived}
              activeShare={shareStatus.activeShare}
            />
          </div>
        </Card>
      ) : null}

      {/* Blueprint Clone Card (All Trip Members) */}
      <Card className="overflow-hidden border-border bg-card">
        <div className="flex items-center justify-between gap-3 border-b border-border bg-secondary/50 px-5 py-3">
          <div className="flex items-center gap-2">
            <CopyPlus className="h-4 w-4 text-foreground" aria-hidden="true" />
            <span className="font-mono text-xs font-semibold tracking-widest uppercase">
              BLUEPRINT CLONE · 進階藍圖開新團
            </span>
          </div>
          <span className="font-mono text-xs text-muted-foreground tabular-nums">
            {days.length} 天
          </span>
        </div>
        <div className="flex flex-wrap items-center justify-between gap-4 bg-surface p-6">
          <div className="space-y-1">
            <h2 className="text-base font-semibold text-foreground">
              以此旅程為藍圖建立新旅程
            </h2>
            <p className="text-xs text-muted-foreground">
              可選擇一併帶入常駐地標、預算分類結構或共用打包清單，並自動剝離所有私人票證與個人帳務。
            </p>
          </div>
          <CloneTripDialog
            sourceTripId={trip.id}
            sourceTitle={trip.title}
            dayCount={days.length}
            triggerLabel="以此旅程開新團"
            triggerTestId="settings-blueprint-clone-btn"
          />
        </div>
      </Card>

      {/* Archive Freeze Toggle (Owner Only) */}
      {isOwner ? (
        <TripArchiveCard
          tripId={trip.id}
          tripTitle={trip.title}
          archivedAt={trip.archivedAt}
        />
      ) : null}

      {/* Full JSON Backup (Owner Only) */}
      {isOwner ? <TripJsonBackupCard tripId={trip.id} /> : null}

      {/* Danger Zone (Owner Only) */}
      {isOwner ? (
        <Card className="overflow-hidden border-destructive/40 bg-card">
          <div className="border-b border-destructive/30 bg-destructive/10 px-5 py-2.5">
            <span className="font-mono text-xs font-semibold tracking-widest text-destructive uppercase">
              DANGER ZONE
            </span>
          </div>
          <div className="bg-surface p-6">
            <DeleteTripCard tripId={trip.id} tripTitle={trip.title} />
          </div>
        </Card>
      ) : null}
    </main>
  );
}
