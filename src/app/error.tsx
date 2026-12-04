"use client";

import { useEffect } from "react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  useEffect(() => {
    console.error("Unhandled route error digest:", error.digest ?? "none");
  }, [error]);

  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-4 py-12">
      <Card>
        <CardHeader>
          <p className="font-mono text-xs text-muted-foreground tabular-nums">
            SYSTEM NOTICE
          </p>
          <CardTitle>發生未預期錯誤</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">
            頁面暫時無法載入，請稍後再試一次。
          </p>
          <Button type="button" onClick={reset} size="sm">
            重新載入
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
