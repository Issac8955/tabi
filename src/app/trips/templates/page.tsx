import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, Luggage } from "lucide-react";
import { PackingTemplatesClient } from "@/components/packing/packing-templates-client";
import { ThemeSwitcher } from "@/components/theme/theme-switcher";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getServerSession } from "@/lib/auth-session";
import { resolveSafeNextPath } from "@/lib/safe-redirect";
import { listUserPackingTemplates } from "@/services/packing-templates";

export const dynamic = "force-dynamic";

export default async function PackingTemplatesPage() {
  const session = await getServerSession();
  if (!session) {
    const safeNext = resolveSafeNextPath("/trips/templates");
    redirect(`/?next=${encodeURIComponent(safeNext)}`);
  }

  const templates = await listUserPackingTemplates(session.user.id);

  return (
    <main className="tabi-page-enter mx-auto min-h-screen w-full max-w-4xl space-y-6 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button asChild variant="outline" size="sm" className="bg-surface">
          <Link href="/trips">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>返回我的旅程</span>
          </Link>
        </Button>

        <ThemeSwitcher compact />
      </div>

      <Card className="overflow-hidden border-border bg-card">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-secondary/50 px-5 py-3">
          <div className="flex items-center gap-2">
            <Luggage className="h-4 w-4 text-foreground" aria-hidden="true" />
            <span className="font-mono text-xs font-semibold tracking-widest uppercase">
              TABI · REUSABLE PACKING TEMPLATES
            </span>
          </div>
          <span className="font-mono text-xs text-muted-foreground tabular-nums">
            跨旅程個人範本庫
          </span>
        </div>

        <div className="space-y-2 bg-surface px-5 py-4">
          <h1 className="text-lg font-bold tracking-tight text-foreground">
            {session.user.name} 的打包範本庫
          </h1>
          <p className="text-xs leading-relaxed text-muted-foreground">
            維護常用的個人打包範本（例如「冬季滑雪裝備」、「東南亞海島輕裝」），可在任一旅程的「準備」分頁一鍵匯入。範本為純個人資產，不會透過公開分享頁或旅程備份外洩。
          </p>
        </div>
      </Card>

      <PackingTemplatesClient initialTemplates={templates} />
    </main>
  );
}
