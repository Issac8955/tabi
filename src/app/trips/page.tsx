import { redirect } from "next/navigation";
import { Compass, Ticket } from "lucide-react";
import { SignOutButton } from "@/components/auth/sign-out-button";
import { Card } from "@/components/ui/card";
import { getServerSession } from "@/lib/auth-session";

export const dynamic = "force-dynamic";

export default async function TripsPage() {
  const session = await getServerSession();
  if (!session) {
    redirect("/");
  }

  return (
    <main className="mx-auto min-h-screen w-full max-w-3xl px-4 py-8">
      <Card className="overflow-hidden border-border bg-card">
        {/* Boarding Pass Passenger Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-secondary/50 px-5 py-3">
          <div className="flex items-center gap-2">
            <Ticket className="h-4 w-4 text-foreground" aria-hidden="true" />
            <span className="font-mono text-xs font-semibold tracking-widest uppercase">
              TABI · PASSENGER MANIFEST
            </span>
          </div>
          <SignOutButton />
        </div>

        {/* Passenger Identity */}
        <div className="grid gap-4 p-6 sm:grid-cols-2">
          <div className="space-y-1">
            <p className="font-mono text-[11px] text-muted-foreground uppercase tracking-wider">
              PASSENGER
            </p>
            <p className="text-lg font-bold text-foreground">
              {session.user.name}
            </p>
          </div>
          <div className="space-y-1">
            <p className="font-mono text-[11px] text-muted-foreground uppercase tracking-wider">
              EMAIL
            </p>
            <p className="font-mono text-sm text-muted-foreground">
              {session.user.email}
            </p>
          </div>
        </div>

        <div className="boarding-perforation" />

        {/* Empty Trip Shell for PR 2 */}
        <div className="space-y-3 bg-white p-6">
          <div className="flex items-center gap-2 text-foreground">
            <Compass className="h-4 w-4" aria-hidden="true" />
            <h1 className="text-base font-semibold">我的旅程</h1>
          </div>
          <p className="text-sm leading-relaxed text-muted-foreground">
            登機證驗證與資料庫連線已就緒。旅程建立、編輯與日數自動同步功能將於 PR 3 推出。
          </p>
        </div>
      </Card>
    </main>
  );
}
