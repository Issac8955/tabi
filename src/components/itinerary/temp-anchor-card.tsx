"use client";

import { useEffect, useState, type FormEvent } from "react";
import {
  Anchor,
  Compass,
  ExternalLink,
  MapPin,
  Plus,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { buildSmartNavigationLinks } from "@/lib/navigation-routing";
import {
  loadUserTempAnchors,
  removeUserTempAnchor,
  saveUserTempAnchor,
  type TempAnchorKind,
  type TempPositionAnchor,
} from "@/lib/temp-anchors";

interface TempAnchorCardProps {
  userId: string;
  tripId: string;
  userCoords?: { lat: number; lng: number } | null;
}

const ANCHOR_KIND_LABELS: Record<TempAnchorKind, string> = {
  parking: "泊車位",
  locker: "Coin Locker",
  meeting: "臨時集合點",
  other: "其他備忘",
};

export function TempAnchorCard({
  userId,
  tripId,
  userCoords = null,
}: TempAnchorCardProps) {
  const [anchors, setAnchors] = useState<TempPositionAnchor[]>([]);
  const [kind, setKind] = useState<TempAnchorKind>("locker");
  const [label, setLabel] = useState("");
  const [attachGps, setAttachGps] = useState(false);

  useEffect(() => {
    setAnchors(loadUserTempAnchors(userId, tripId));
  }, [userId, tripId]);

  useEffect(() => {
    if (userCoords) {
      setAttachGps(true);
    }
  }, [userCoords]);

  function handleAddAnchor(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmed = label.trim();
    if (!trimmed) {
      toast.error("請輸入臨時位置備忘（例如 B2 區 C-18 號儲物櫃）");
      return;
    }

    const useGps = attachGps && userCoords;
    const anchor: TempPositionAnchor = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      tripId,
      kind,
      label: trimmed.slice(0, 140),
      lat: useGps ? userCoords.lat : null,
      lng: useGps ? userCoords.lng : null,
      createdAt: new Date().toISOString(),
    };

    const next = saveUserTempAnchor(userId, anchor);
    setAnchors(next);
    setLabel("");
    toast.success("已於本機記低臨時位置錨點（登出自動清除）");
  }

  function handleDeleteAnchor(anchorId: string) {
    const next = removeUserTempAnchor(userId, anchorId, tripId);
    setAnchors(next);
    toast.success("已移除臨時位置錨點");
  }

  return (
    <Card
      data-testid="temp-anchor-card"
      className="overflow-hidden border-border bg-card"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-secondary/45 px-4 py-2.5">
        <div className="flex items-center gap-2">
          <Anchor className="h-4 w-4 text-foreground" aria-hidden="true" />
          <span className="font-mono text-xs font-semibold tracking-wider text-foreground uppercase">
            FIELD ANCHOR · 本機臨時位置備忘
          </span>
        </div>
        <span className="font-mono text-[10px] text-muted-foreground">
          純存本機 · 登出即清
        </span>
      </div>

      <div className="space-y-3 bg-surface p-4">
        <form onSubmit={handleAddAnchor} className="space-y-2.5">
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-[140px_minmax(0,1fr)_auto]">
            <div>
              <Label htmlFor="temp-anchor-kind" className="sr-only">
                類型
              </Label>
              <Select
                value={kind}
                onValueChange={(val) => setKind(val as TempAnchorKind)}
              >
                <SelectTrigger
                  id="temp-anchor-kind"
                  className="h-10 bg-card text-xs"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="locker">Coin Locker</SelectItem>
                  <SelectItem value="parking">泊車位</SelectItem>
                  <SelectItem value="meeting">臨時集合點</SelectItem>
                  <SelectItem value="other">其他備忘</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div>
              <Label htmlFor="temp-anchor-label" className="sr-only">
                位置備忘
              </Label>
              <Input
                id="temp-anchor-label"
                data-testid="temp-anchor-input"
                type="text"
                maxLength={140}
                placeholder="例如：新宿南口 B1 24號儲物櫃 / P3 綠色柱位"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
                className="h-10 bg-card text-xs"
              />
            </div>

            <Button
              type="submit"
              size="sm"
              data-testid="temp-anchor-save-btn"
              className="h-10 min-w-[44px]"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>記低位置</span>
            </Button>
          </div>

          {userCoords ? (
            <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={attachGps}
                onChange={(e) => setAttachGps(e.target.checked)}
                className="h-3.5 w-3.5 accent-foreground"
              />
              <Compass className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="font-mono tabular-nums">
                附帶目前 GPS 座標（{userCoords.lat.toFixed(4)},{" "}
                {userCoords.lng.toFixed(4)}）
              </span>
            </label>
          ) : null}
        </form>

        {anchors.length > 0 ? (
          <div className="space-y-2 border-t border-dashed border-border pt-2.5">
            {anchors.map((anchor) => {
              const nav =
                anchor.lat !== null && anchor.lng !== null
                  ? buildSmartNavigationLinks({
                      localName: anchor.label,
                      lat: anchor.lat,
                      lng: anchor.lng,
                    })
                  : null;
              return (
                <div
                  key={anchor.id}
                  data-testid="temp-anchor-item"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-sm border border-border bg-card px-3 py-2"
                >
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="rounded-sm border border-border bg-surface px-1.5 py-0.5 font-mono text-[10px] font-medium text-foreground">
                        {ANCHOR_KIND_LABELS[anchor.kind]}
                      </span>
                      <span className="break-words text-xs font-semibold text-foreground">
                        {anchor.label}
                      </span>
                    </div>
                    {anchor.lat !== null && anchor.lng !== null ? (
                      <p className="flex items-center gap-1 font-mono text-[11px] text-muted-foreground tabular-nums">
                        <MapPin className="h-3 w-3" aria-hidden="true" />
                        <span>
                          {anchor.lat.toFixed(5)}, {anchor.lng.toFixed(5)}
                        </span>
                      </p>
                    ) : null}
                  </div>

                  <div className="flex shrink-0 items-center gap-1">
                    {nav?.primaryUrl ? (
                      <Button
                        asChild
                        variant="outline"
                        size="sm"
                        className="h-9 bg-surface px-2.5 text-xs"
                      >
                        <a
                          href={nav.primaryUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          <ExternalLink className="h-3 w-3" aria-hidden="true" />
                          <span>導航返回</span>
                        </a>
                      </Button>
                    ) : null}

                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      data-testid={`temp-anchor-delete-${anchor.id}`}
                      aria-label={`刪除臨時錨點 ${anchor.label}`}
                      onClick={() => handleDeleteAnchor(anchor.id)}
                      className="h-11 w-11 text-destructive hover:text-destructive"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              );
            })}
          </div>
        ) : null}
      </div>
    </Card>
  );
}
