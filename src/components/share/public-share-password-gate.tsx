"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, KeyRound, Loader2, Lock } from "lucide-react";
import { ThemeSwitcher } from "@/components/theme/theme-switcher";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

interface PublicSharePasswordGateProps {
  rawToken: string;
}

export function PublicSharePasswordGate({
  rawToken,
}: PublicSharePasswordGateProps) {
  const router = useRouter();
  const [password, setPassword] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);
    if (!password) {
      setErrorMessage("請輸入通行密碼");
      return;
    }

    setIsSubmitting(true);
    try {
      const response = await fetch(
        `/api/share/${encodeURIComponent(rawToken)}/unlock`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
          },
          body: JSON.stringify({ password }),
        },
      );
      const body = (await response.json()) as {
        ok?: boolean;
        message?: string;
      };
      if (!response.ok || !body.ok) {
        setErrorMessage(body.message ?? "通行密碼驗證失敗，請重試");
        return;
      }

      setPassword("");
      router.refresh();
    } catch {
      setErrorMessage("驗證通行密碼時發生網路異常，請稍後再試。");
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <main className="tabi-page-enter mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-4 py-10">
      <div className="mb-3 flex items-center justify-between gap-2">
        <Button asChild variant="outline" size="sm" className="bg-surface">
          <Link href="/">
            <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
            <span>返回首頁</span>
          </Link>
        </Button>
        <ThemeSwitcher compact />
      </div>

      <Card className="overflow-hidden border-border bg-card">
        <div className="flex items-center justify-between border-b border-border bg-secondary/50 px-5 py-3">
          <div className="flex items-center gap-2">
            <Lock className="h-4 w-4 text-foreground" aria-hidden="true" />
            <span className="font-mono text-xs font-semibold tracking-widest uppercase">
              PASSENGER CHECKPOINT
            </span>
          </div>
          <span className="font-mono text-xs text-muted-foreground">
            PASSCODE REQUIRED
          </span>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 bg-surface p-6">
          <div className="space-y-1.5">
            <h1 className="text-xl font-bold tracking-tight text-foreground">
              輸入通行密碼解鎖行程
            </h1>
            <p className="text-xs leading-relaxed text-muted-foreground">
              旅程擁有者已為此公開分享頁啟用密碼保護，請輸入通行密碼以檢視唯讀行程與同行者指南。
            </p>
          </div>

          {errorMessage ? (
            <div
              role="alert"
              className="rounded-sm border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive"
            >
              {errorMessage}
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="share-unlock-password">通行密碼</Label>
            <Input
              id="share-unlock-password"
              type="password"
              autoComplete="current-password"
              placeholder="請輸入分享通行密碼"
              disabled={isSubmitting}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          <Button type="submit" disabled={isSubmitting} className="w-full">
            {isSubmitting ? (
              <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
            ) : (
              <KeyRound className="h-4 w-4" aria-hidden="true" />
            )}
            <span>解鎖檢視行程</span>
          </Button>
        </form>
      </Card>
    </main>
  );
}
