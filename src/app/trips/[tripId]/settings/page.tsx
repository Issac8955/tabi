import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, Globe, Settings, Users } from "lucide-react";
import { TripInvitationsPanel } from "@/components/collaboration/trip-invitations-panel";
import { TripMembersPanel } from "@/components/collaboration/trip-members-panel";
import { TripPublicSharePanel } from "@/components/share/trip-public-share-panel";
import { DeleteTripCard } from "@/components/trips/delete-trip-card";
import { TripRoleBadge } from "@/components/trips/trip-role-badge";
import { TripSettingsForm } from "@/components/trips/trip-settings-form";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getServerSession } from "@/lib/auth-session";
import { resolveSafeNextPath } from "@/lib/safe-redirect";
import {
  listTripInvitations,
  listTripMembers,
} from "@/services/collaboration";
import { AppError } from "@/services/errors";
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

  const { trip, role, scheduledCountByDayNumber } = data;
  const canEdit = role === "owner" || role === "editor";
  const isOwner = role === "owner";

  const [members, invitations, shareStatus] = await Promise.all([
    listTripMembers(session.user.id, tripId),
    isOwner ? listTripInvitations(session.user.id, tripId) : Promise.resolve([]),
    isOwner
      ? getTripPublicShareStatus(session.user.id, tripId)
      : Promise.resolve({ activeShare: null }),
  ]);

  return (
    <main className="mx-auto min-h-screen w-full max-w-2xl space-y-6 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Button asChild variant="outline" size="sm" className="bg-white">
          <Link href={`/trips/${trip.id}`}>
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>返回行程本</span>
          </Link>
        </Button>

        <Button asChild variant="ghost" size="sm">
          <Link href="/trips">所有旅程</Link>
        </Button>
      </div>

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

        <div className="space-y-4 bg-white p-6">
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
            initialValues={{
              title: trip.title,
              destination: trip.destination,
              startDate: trip.startDate,
              endDate: trip.endDate,
              timezone: trip.timezone,
              baseCurrency: trip.baseCurrency,
            }}
            canEdit={canEdit}
            scheduledCountByDayNumber={scheduledCountByDayNumber}
          />
        </div>
      </Card>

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

        <div className="space-y-4 bg-white p-6">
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
            members={members}
          />

          {isOwner ? (
            <TripInvitationsPanel tripId={trip.id} invitations={invitations} />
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

          <div className="space-y-4 bg-white p-6">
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
              activeShare={shareStatus.activeShare}
            />
          </div>
        </Card>
      ) : null}

      {/* Danger Zone (Owner Only) */}
      {isOwner ? (
        <Card className="overflow-hidden border-destructive/40 bg-card">
          <div className="border-b border-destructive/25 bg-destructive/5 px-5 py-2.5">
            <span className="font-mono text-xs font-semibold tracking-widest text-destructive uppercase">
              DANGER ZONE
            </span>
          </div>
          <div className="bg-white p-6">
            <DeleteTripCard tripId={trip.id} tripTitle={trip.title} />
          </div>
        </Card>
      ) : null}
    </main>
  );
}
