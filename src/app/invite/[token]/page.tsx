import Link from "next/link";
import { Calendar, MapPin, Ticket } from "lucide-react";
import { AcceptInviteButton } from "@/components/collaboration/accept-invite-button";
import { ThemeSwitcher } from "@/components/theme/theme-switcher";
import { TripRoleBadge } from "@/components/trips/trip-role-badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getServerSession } from "@/lib/auth-session";
import { getInvitationPreview } from "@/services/collaboration";

export const dynamic = "force-dynamic";

interface InvitePageProps {
  params: Promise<{ token: string }>;
}

export default async function InvitePage({ params }: InvitePageProps) {
  const { token } = await params;
  const session = await getServerSession();

  let preview = null;
  try {
    preview = await getInvitationPreview(token, session?.user.id);
  } catch {
    preview = null;
  }

  if (!preview) {
    return (
      <main className="tabi-page-enter mx-auto flex min-h-screen w-full max-w-xl flex-col justify-center px-4 py-10">
        <div className="mb-3 flex justify-end">
          <ThemeSwitcher compact />
        </div>
        <Card className="overflow-hidden border-border bg-card">
          <div className="flex items-center justify-between border-b border-border bg-secondary/50 px-5 py-3">
            <div className="flex items-center gap-2">
              <Ticket className="h-4 w-4 text-foreground" aria-hidden="true" />
              <span className="font-mono text-xs font-semibold tracking-widest uppercase">
                TABI · BOARDING INVITATION
              </span>
            </div>
            <span className="font-mono text-xs text-destructive">INVALID</span>
          </div>

          <div className="space-y-4 bg-surface p-6">
            <h1 className="text-xl font-bold tracking-tight text-foreground">
              邀請連結無效或不存在
            </h1>
            <p className="text-sm leading-relaxed text-muted-foreground">
              此邀請連結可能已拼寫錯誤或不存在，請請旅程主辦人重新產生並傳送邀請連結給你。
            </p>
            <Button asChild variant="outline" size="sm" className="bg-card">
              <Link href={session ? "/trips" : "/"}>
                {session ? "前往我的旅程" : "返回首頁"}
              </Link>
            </Button>
          </div>
        </Card>
      </main>
    );
  }

  const expiryDateStr = preview.expiresAt.toISOString().slice(0, 10);
  const loginReturnUrl = `/?next=${encodeURIComponent(`/invite/${token}`)}`;

  return (
    <main className="tabi-page-enter mx-auto flex min-h-screen w-full max-w-xl flex-col justify-center px-4 py-10">
      <div className="mb-3 flex justify-end">
        <ThemeSwitcher compact />
      </div>
      <Card className="overflow-hidden border-border bg-card">
        <div className="flex items-center justify-between border-b border-border bg-secondary/50 px-5 py-3">
          <div className="flex items-center gap-2">
            <Ticket className="h-4 w-4 text-foreground" aria-hidden="true" />
            <span className="font-mono text-xs font-semibold tracking-widest uppercase">
              TABI · BOARDING INVITATION
            </span>
          </div>
          <TripRoleBadge role={preview.role} />
        </div>

        <div className="space-y-4 p-6">
          <div className="space-y-1">
            <p className="text-xs text-muted-foreground">
              {preview.inviterName} 邀請你同行參與旅程
            </p>
            <h1 className="break-words text-2xl font-bold tracking-tight text-foreground">
              {preview.trip.title}
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted-foreground">
            <span className="inline-flex items-center gap-1.5 font-mono text-foreground">
              <MapPin className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              {preview.trip.destination}
            </span>
            <span className="inline-flex items-center gap-1.5 font-mono tabular-nums text-foreground">
              <Calendar className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              {preview.trip.startDate} → {preview.trip.endDate}
            </span>
          </div>

          <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
            邀請有效期限：{expiryDateStr}
          </p>
        </div>

        <div className="boarding-perforation" />

        <div className="space-y-4 bg-surface p-6">
          {preview.alreadyMember ? (
            <div className="space-y-3">
              <p className="text-sm text-foreground">
                你已經是這趟旅程的成員，可直接開啟行程本。
              </p>
              <Button asChild>
                <Link href={`/trips/${preview.trip.id}`}>前往旅程行程本</Link>
              </Button>
            </div>
          ) : preview.status !== "active" ? (
            <div className="space-y-3">
              <p className="text-sm text-destructive">
                {preview.status === "accepted"
                  ? "此邀請連結已被使用。"
                  : preview.status === "revoked"
                    ? "此邀請連結已被旅程擁有者撤銷。"
                    : "此邀請連結已超過有效期限。"}
              </p>
              <Button asChild variant="outline" size="sm" className="bg-card">
                <Link href={session ? "/trips" : "/"}>
                  {session ? "前往我的旅程" : "返回首頁"}
                </Link>
              </Button>
            </div>
          ) : !session ? (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">
                請先登入或註冊你的 Tabi 帳號，完成驗證後將自動返回此登機邀請頁。
              </p>
              <Button asChild className="w-full sm:w-auto">
                <Link href={loginReturnUrl}>前往登入／註冊並加入旅程</Link>
              </Button>
            </div>
          ) : (
            <div className="space-y-3">
              <p className="text-xs text-muted-foreground">
                目前登入身分：<span className="font-mono text-foreground">{session.user.email}</span>
              </p>
              <AcceptInviteButton token={token} />
            </div>
          )}
        </div>
      </Card>
    </main>
  );
}
