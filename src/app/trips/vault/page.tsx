import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, KeyRound, ShieldCheck } from "lucide-react";
import { PersonalVaultClient } from "@/components/vault/personal-vault-client";
import { ThemeSwitcher } from "@/components/theme/theme-switcher";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { getServerSession } from "@/lib/auth-session";
import { resolveSafeNextPath } from "@/lib/safe-redirect";
import { AppError } from "@/services/errors";
import { listUserVaultItems, type VaultItemSummary } from "@/services/vault";

export const dynamic = "force-dynamic";

export default async function PersonalVaultPage() {
  const session = await getServerSession();
  if (!session) {
    const safeNext = resolveSafeNextPath("/trips/vault");
    redirect(`/?next=${encodeURIComponent(safeNext)}`);
  }

  let items: VaultItemSummary[] = [];
  let configError: string | null = null;

  try {
    items = await listUserVaultItems(session.user.id);
  } catch (error) {
    if (error instanceof AppError) {
      configError = error.message;
    } else {
      throw error;
    }
  }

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
            <KeyRound className="h-4 w-4 text-foreground" aria-hidden="true" />
            <span className="font-mono text-xs font-semibold tracking-widest uppercase">
              TABI · PERSONAL TRAVELER VAULT
            </span>
          </div>
          <span
            style={{
              color: "var(--stamp-lodging)",
              borderColor:
                "color-mix(in srgb, var(--stamp-lodging) 45%, transparent)",
              backgroundColor:
                "color-mix(in srgb, var(--stamp-lodging) 12%, transparent)",
            }}
            className="inline-flex items-center gap-1 rounded-sm border px-2 py-0.5 font-mono text-[10px] font-semibold"
          >
            <ShieldCheck className="h-3 w-3" aria-hidden="true" />
            <span>AES-256-GCM 個人私有隔離</span>
          </span>
        </div>

        <div className="space-y-2 bg-surface px-5 py-4">
          <h1 className="text-lg font-bold tracking-tight text-foreground">
            {session.user.name} 的個人常備匣
          </h1>
          <p className="text-xs leading-relaxed text-muted-foreground">
            儲存常客會員號、旅遊保單號、緊急聯絡備註與護照效期提醒（建議僅存到期日與提醒備註，勿存完整證號）。預設採遮罩顯示，永不隨公開分享或旅程備份外洩。
          </p>
        </div>
      </Card>

      {configError ? (
        <Card className="border-destructive/40 bg-card p-5 text-sm text-destructive">
          {configError}
        </Card>
      ) : (
        <PersonalVaultClient initialItems={items} />
      )}
    </main>
  );
}
