"use client";

import { useEffect } from "react";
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
    <html lang="zh-Hant">
      <body className="min-h-screen bg-[#F7F5F0] text-[#181715] antialiased">
        <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-4 py-12">
          <div className="overflow-hidden rounded-md border border-[#E2DDD3] bg-[#FCFBF8]">
            <div className="flex items-center justify-between border-b border-[#E2DDD3] bg-[#EFECE4]/70 px-5 py-3">
              <span className="font-mono text-xs font-semibold tracking-widest uppercase">
                TABI · SYSTEM RECOVERY
              </span>
              <span className="font-mono text-[11px] text-[#6B665E]">
                ERR-500
              </span>
            </div>

            <div className="space-y-2 p-6">
              <h1 className="text-lg font-bold tracking-tight text-[#181715]">
                系統發生未預期錯誤
              </h1>
              <p className="text-sm leading-relaxed text-[#6B665E]">
                頁面暫時無法正常顯示，你可以嘗試重新載入，或先返回登機證首頁。
              </p>
            </div>

            <div className="boarding-perforation" />

            <div className="flex flex-wrap items-center gap-2 bg-white px-6 py-4">
              <button
                type="button"
                onClick={reset}
                className="inline-flex h-8 items-center justify-center rounded-md bg-[#181715] px-3 text-xs font-medium text-[#FCFBF8] hover:bg-[#181715]/90"
              >
                重新載入
              </button>
              <button
                type="button"
                onClick={() => window.location.assign("/")}
                className="inline-flex h-8 items-center justify-center rounded-md border border-[#E2DDD3] bg-white px-3 text-xs font-medium text-[#181715] hover:bg-[#EFECE4]/60"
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
