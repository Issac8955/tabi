import { Download, FileJson } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";

interface TripJsonBackupCardProps {
  tripId: string;
}

export function TripJsonBackupCard({ tripId }: TripJsonBackupCardProps) {
  return (
    <Card className="overflow-hidden border-border bg-card">
      <div className="flex items-center justify-between gap-3 border-b border-border bg-secondary/50 px-5 py-3">
        <div className="flex items-center gap-2">
          <FileJson className="h-4 w-4 text-foreground" aria-hidden="true" />
          <span className="font-mono text-xs font-semibold tracking-widest uppercase">
            FULL JSON BACKUP
          </span>
        </div>
        <span className="font-mono text-xs text-muted-foreground">
          僅擁有者可匯出
        </span>
      </div>

      <div className="space-y-4 bg-surface p-6">
        <div className="space-y-1">
          <h2 className="text-base font-semibold text-foreground">
            匯出完整旅程 JSON 備份
          </h2>
          <p className="text-xs leading-relaxed text-muted-foreground">
            打包下載行程日程、釘選地標、團隊共享票證、共用清單與分帳銷帳資料（以及僅屬於你自己的私人票證與個人項目；系統會嚴格排除其他旅伴的私人與個人紀錄）。
          </p>
        </div>

        <div>
          <Button asChild variant="outline" size="sm" className="bg-card">
            <a
              href={`/api/trips/${encodeURIComponent(tripId)}/export/json`}
              download
            >
              <Download className="h-3.5 w-3.5" aria-hidden="true" />
              <span>匯出完整旅程 JSON 備份</span>
            </a>
          </Button>
        </div>
      </div>
    </Card>
  );
}
