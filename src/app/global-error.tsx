"use client";

import { useEffect } from "react";
import { buildThemeInitScript } from "@/lib/theme";
import "./globals.css";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Global error digest:", error.digest ?? "none");
  }, [error]);

  return (
    <html lang="zh-Hant" suppressHydrationWarning>
      <head>
        <script
          dangerouslySetInnerHTML={{ __html: buildThemeInitScript() }}
        />
      </head>
      <body className="min-h-screen bg-background text-foreground antialiased">
        <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-4 py-12">
          <div className="overflow-hidden rounded-md border border-border bg-card">
            <div className="flex items-center justify-between border-b border-border bg-secondary/70 px-5 py-3">
              <span className="font-mono text-xs font-semibold tracking-widest uppercase">
                TABI · SYSTEM RECOVERY
              </span>
              <span className="font-mono text-[11px] text-muted-foreground">
                ERR-500
              </span>
            </div>

            <div className="space-y-2 p-6">
              <h1 className="text-lg font-bold tracking-tight text-foreground">
                系統發生未預期錯誤
              </h1>
              <p className="text-sm leading-relaxed text-muted-foreground">
                頁面暫時無法正常顯示，你可以嘗試重新載入，或先返回登機證首頁。
              </p>
            </div>

            <div className="boarding-perforation" />

            <div className="flex flex-wrap items-center gap-2 bg-surface px-6 py-4">
              <button
                type="button"
                onClick={reset}
                className="inline-flex h-8 items-center justify-center rounded-md bg-primary px-3 text-xs font-medium text-primary-foreground hover:bg-primary/90"
              >
                重新載入
              </button>
              <button
                type="button"
                onClick={() => window.location.assign("/")}
                className="inline-flex h-8 items-center justify-center rounded-md border border-border bg-surface px-3 text-xs font-medium text-foreground hover:bg-secondary/60"
              >
                返回首頁
              </button>
            </div>
          </div>
        </main>
      </body>
    </html>
  );
}
