import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default function NotFoundPage() {
  return (
    <main className="mx-auto flex min-h-screen w-full max-w-md flex-col justify-center px-4 py-12">
      <Card>
        <CardHeader>
          <p className="font-mono text-xs text-muted-foreground tabular-nums">
            ERROR 404
          </p>
          <CardTitle>找不到此頁面</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-sm text-muted-foreground">
            你查詢的行程或頁面不存在，可能已被移除或網址有誤。
          </p>
          <Button asChild variant="outline" size="sm">
            <Link href="/">返回首頁</Link>
          </Button>
        </CardContent>
      </Card>
    </main>
  );
}
