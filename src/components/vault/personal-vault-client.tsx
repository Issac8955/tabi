"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Pencil,
  Plus,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import { VAULT_ITEM_CATEGORIES, type VaultItemCategory } from "@/db/schema";
import { VAULT_CATEGORY_META } from "@/lib/validations/vault";
import type { VaultItemSummary } from "@/services/vault";

interface PersonalVaultClientProps {
  initialItems: VaultItemSummary[];
}

export function PersonalVaultClient({
  initialItems,
}: PersonalVaultClientProps) {
  const router = useRouter();
  const [items, setItems] = useState<VaultItemSummary[]>(initialItems);
  const [revealedValues, setRevealedValues] = useState<Record<string, string>>(
    {},
  );
  const [busyRevealId, setBusyRevealId] = useState<string | null>(null);
  const [busyDeleteId, setBusyDeleteId] = useState<string | null>(null);

  // Add / Edit modal state
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<VaultItemSummary | null>(null);
  const [category, setCategory] = useState<VaultItemCategory>("loyalty");
  const [label, setLabel] = useState("");
  const [value, setValue] = useState("");
  const [expiresOn, setExpiresOn] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  function openCreateDialog() {
    setEditingItem(null);
    setCategory("loyalty");
    setLabel("");
    setValue("");
    setExpiresOn("");
    setDialogOpen(true);
  }

  function openEditDialog(item: VaultItemSummary) {
    setEditingItem(item);
    setCategory(item.category);
    setLabel(item.label);
    setValue(revealedValues[item.id] ?? "");
    setExpiresOn(item.expiresOn ?? "");
    setDialogOpen(true);
  }

  async function fetchPlaintext(itemId: string): Promise<string | null> {
    if (revealedValues[itemId] !== undefined) {
      return revealedValues[itemId]!;
    }
    setBusyRevealId(itemId);
    try {
      const res = await fetch(`/api/vault/${itemId}/reveal`, {
        method: "GET",
        cache: "no-store",
      });
      const json = (await res.json()) as {
        ok?: boolean;
        data?: { value: string };
        message?: string;
      };
      if (!res.ok || !json.ok || !json.data) {
        toast.error(json.message ?? "解密失敗，請稍後再試");
        return null;
      }
      setRevealedValues((prev) => ({ ...prev, [itemId]: json.data!.value }));
      return json.data.value;
    } catch {
      toast.error("讀取解密內容時發生異常");
      return null;
    } finally {
      setBusyRevealId(null);
    }
  }

  async function handleToggleReveal(itemId: string) {
    if (revealedValues[itemId] !== undefined) {
      setRevealedValues((prev) => {
        const next = { ...prev };
        delete next[itemId];
        return next;
      });
      return;
    }
    await fetchPlaintext(itemId);
  }

  async function handleCopyValue(item: VaultItemSummary) {
    const plaintext = await fetchPlaintext(item.id);
    if (plaintext === null) return;
    try {
      await navigator.clipboard.writeText(plaintext);
      toast.success(`已複製「${item.label}」內容`);
    } catch {
      toast.error("無法存取剪貼簿，請改用展開後手動複製");
    }
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedLabel = label.trim();
    const trimmedValue = value.trim();

    if (!trimmedLabel) {
      toast.error("請輸入項目名稱");
      return;
    }
    if (!editingItem && !trimmedValue) {
      toast.error("請輸入機密內容或編號");
      return;
    }

    setIsSaving(true);
    try {
      const isEditing = Boolean(editingItem);
      const endpoint = isEditing ? `/api/vault/${editingItem!.id}` : "/api/vault";
      const method = isEditing ? "PATCH" : "POST";
      const payload: Record<string, unknown> = {
        category,
        label: trimmedLabel,
        expiresOn: expiresOn.trim() ? expiresOn.trim() : null,
      };
      if (!isEditing || trimmedValue.length > 0) {
        payload.value = trimmedValue;
      }

      const res = await fetch(endpoint, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        data?: { item: VaultItemSummary };
        message?: string;
      };

      if (!res.ok || !json.ok || !json.data) {
        toast.error(json.message ?? "儲存常備匣項目失敗");
        return;
      }

      const saved = json.data.item;
      if (isEditing) {
        setItems((prev) => prev.map((it) => (it.id === saved.id ? saved : it)));
        setRevealedValues((prev) => {
          const next = { ...prev };
          delete next[saved.id];
          return next;
        });
        toast.success(`已更新「${saved.label}」`);
      } else {
        setItems((prev) => [saved, ...prev]);
        toast.success(`已加密儲存「${saved.label}」`);
      }

      setDialogOpen(false);
      router.refresh();
    } catch {
      toast.error("儲存常備匣項目時發生異常");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleDelete(item: VaultItemSummary) {
    setBusyDeleteId(item.id);
    try {
      const res = await fetch(`/api/vault/${item.id}`, {
        method: "DELETE",
      });
      const json = (await res.json()) as { ok?: boolean; message?: string };
      if (!res.ok || !json.ok) {
        toast.error(json.message ?? "刪除項目失敗");
        return;
      }
      setItems((prev) => prev.filter((it) => it.id !== item.id));
      setRevealedValues((prev) => {
        const next = { ...prev };
        delete next[item.id];
        return next;
      });
      toast.success(`已刪除「${item.label}」`);
      router.refresh();
    } catch {
      toast.error("刪除項目時發生異常");
    } finally {
      setBusyDeleteId(null);
    }
  }

  return (
    <>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-xs text-muted-foreground tabular-nums">
            共 {items.length} 筆個人加密項目
          </span>
          <Button
            type="button"
            size="sm"
            data-testid="vault-add-btn"
            onClick={openCreateDialog}
            className="min-h-[44px]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>新增常備項目</span>
          </Button>
        </div>

        {items.length === 0 ? (
          <Card className="border-dashed border-border bg-card p-6 text-center">
            <p className="text-sm font-medium text-foreground">
              個人常備匣目前為空
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              可存入航空公司會員卡號、旅遊保險單號、緊急聯絡備忘與護照到期日提醒。
            </p>
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
            {items.map((item) => {
              const meta = VAULT_CATEGORY_META[item.category];
              const isRevealed = revealedValues[item.id] !== undefined;
              const isBusyReveal = busyRevealId === item.id;
              const isBusyDelete = busyDeleteId === item.id;
              const displayValue = isRevealed
                ? revealedValues[item.id]!
                : item.maskedPreview;

              return (
                <Card
                  key={item.id}
                  data-testid={`vault-card-${item.id}`}
                  className="overflow-hidden border-border bg-card"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-secondary/45 px-4 py-2.5">
                    <span
                      style={{
                        color: meta.stampCssVar,
                        borderColor: `color-mix(in srgb, ${meta.stampCssVar} 45%, transparent)`,
                        backgroundColor: `color-mix(in srgb, ${meta.stampCssVar} 14%, transparent)`,
                      }}
                      className="rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-semibold"
                    >
                      {meta.label}
                    </span>

                    {item.expiryStatus.isExpiringSoon ? (
                      <span
                        data-testid="vault-expiring-badge"
                        style={{
                          color: "var(--stamp-attraction)",
                          borderColor:
                            "color-mix(in srgb, var(--stamp-attraction) 45%, transparent)",
                          backgroundColor:
                            "color-mix(in srgb, var(--stamp-attraction) 14%, transparent)",
                        }}
                        className="inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-semibold tabular-nums"
                      >
                        <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                        <span>
                          {item.expiryStatus.isExpired
                            ? "已到期"
                            : `即將到期 · 剩 ${item.expiryStatus.daysRemaining} 天`}
                        </span>
                      </span>
                    ) : null}
                  </div>

                  <div className="space-y-3 bg-surface p-4">
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <h2 className="break-words text-sm font-bold text-foreground">
                          {item.label}
                        </h2>
                        {item.expiresOn ? (
                          <p className="mt-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
                            到期日：{item.expiresOn}
                          </p>
                        ) : null}
                      </div>

                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          aria-label={`編輯 ${item.label}`}
                          onClick={() => openEditDialog(item)}
                          className="h-11 w-11 text-muted-foreground hover:text-foreground"
                        >
                          <Pencil className="h-4 w-4" aria-hidden="true" />
                        </Button>
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          disabled={isBusyDelete}
                          aria-label={`刪除 ${item.label}`}
                          onClick={() => handleDelete(item)}
                          className="h-11 w-11 text-destructive hover:text-destructive"
                        >
                          {isBusyDelete ? (
                            <Loader2
                              className="h-4 w-4 animate-spin"
                              aria-hidden="true"
                            />
                          ) : (
                            <Trash2 className="h-4 w-4" aria-hidden="true" />
                          )}
                        </Button>
                      </div>
                    </div>

                    <div className="boarding-perforation" />

                    <div className="flex items-center justify-between gap-2 rounded-sm border border-border bg-card px-3 py-2">
                      <span
                        data-testid={`vault-value-${item.id}`}
                        className="min-w-0 break-all font-mono text-xs font-medium text-foreground tabular-nums"
                      >
                        {displayValue}
                      </span>

                      <div className="flex shrink-0 items-center gap-1">
                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          data-testid={`vault-reveal-btn-${item.id}`}
                          disabled={isBusyReveal}
                          aria-label={
                            isRevealed
                              ? `隱藏 ${item.label} 內容`
                              : `顯示 ${item.label} 明文`
                          }
                          onClick={() => handleToggleReveal(item.id)}
                          className="h-11 w-11 bg-surface"
                        >
                          {isBusyReveal ? (
                            <Loader2
                              className="h-4 w-4 animate-spin"
                              aria-hidden="true"
                            />
                          ) : isRevealed ? (
                            <EyeOff className="h-4 w-4" aria-hidden="true" />
                          ) : (
                            <Eye className="h-4 w-4" aria-hidden="true" />
                          )}
                        </Button>

                        <Button
                          type="button"
                          variant="outline"
                          size="icon"
                          data-testid={`vault-copy-btn-${item.id}`}
                          disabled={isBusyReveal}
                          aria-label={`複製 ${item.label} 內容`}
                          onClick={() => handleCopyValue(item)}
                          className="h-11 w-11 bg-surface"
                        >
                          <Copy className="h-4 w-4" aria-hidden="true" />
                        </Button>
                      </div>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] w-[calc(100vw-1.5rem)] max-w-md overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <KeyRound className="h-4 w-4" aria-hidden="true" />
              <span>
                {editingItem ? "編輯個人常備匣項目" : "新增個人常備匣項目"}
              </span>
            </DialogTitle>
            <DialogDescription>
              內容會於伺服器端以 AES-256-GCM 加密儲存，僅本人點擊展開時解密顯示。
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSave} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="vault-category">分類</Label>
              <Select
                disabled={isSaving}
                value={category}
                onValueChange={(val) => setCategory(val as VaultItemCategory)}
              >
                <SelectTrigger id="vault-category">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {VAULT_ITEM_CATEGORIES.map((cat) => (
                    <SelectItem key={cat} value={cat}>
                      {VAULT_CATEGORY_META[cat].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="vault-label">明文標籤（列表識別用）</Label>
              <Input
                id="vault-label"
                data-testid="vault-input-label"
                type="text"
                maxLength={100}
                required
                disabled={isSaving}
                placeholder="例：國泰 Asia Miles ／ 東京旅遊保單"
                value={label}
                onChange={(e) => setLabel(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="vault-value">
                {editingItem
                  ? "加密內容（留空則保留原密文不變）"
                  : "機密號碼或備註內容"}
              </Label>
              <Textarea
                id="vault-value"
                data-testid="vault-input-value"
                rows={3}
                maxLength={2000}
                required={!editingItem}
                disabled={isSaving}
                placeholder={VAULT_CATEGORY_META[category].placeholder}
                value={value}
                onChange={(e) => setValue(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="vault-expires-on">
                到期日提醒（選填；180 天內自動標註即將到期）
              </Label>
              <Input
                id="vault-expires-on"
                data-testid="vault-input-expires"
                type="date"
                disabled={isSaving}
                className="font-mono tabular-nums"
                value={expiresOn}
                onChange={(e) => setExpiresOn(e.target.value)}
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={isSaving}
                onClick={() => setDialogOpen(false)}
              >
                取消
              </Button>
              <Button
                type="submit"
                data-testid="vault-submit-btn"
                disabled={isSaving}
              >
                {isSaving ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : null}
                <span>{editingItem ? "更新儲存" : "加密儲存"}</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
