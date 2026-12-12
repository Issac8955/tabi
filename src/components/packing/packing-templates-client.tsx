"use client";

import { useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Luggage, Pencil, Plus, Trash2, X } from "lucide-react";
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
import {
  PACKING_CATEGORIES,
  PACKING_CATEGORY_META,
  type PackingCategoryValue,
} from "@/lib/constants";
import type { PackingTemplateWithItems } from "@/services/packing-templates";

interface PackingTemplatesClientProps {
  initialTemplates: PackingTemplateWithItems[];
}

interface EditableTemplateItem {
  category: PackingCategoryValue;
  name: string;
  quantity: number;
}

export function PackingTemplatesClient({
  initialTemplates,
}: PackingTemplatesClientProps) {
  const router = useRouter();
  const [templates, setTemplates] =
    useState<PackingTemplateWithItems[]>(initialTemplates);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editingTemplate, setEditingTemplate] =
    useState<PackingTemplateWithItems | null>(null);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [draftItems, setDraftItems] = useState<EditableTemplateItem[]>([
    { category: "documents", name: "", quantity: 1 },
  ]);
  const [isSaving, setIsSaving] = useState(false);
  const [busyDeleteId, setBusyDeleteId] = useState<string | null>(null);

  function openCreateDialog() {
    setEditingTemplate(null);
    setName("");
    setDescription("");
    setDraftItems([{ category: "gear", name: "", quantity: 1 }]);
    setDialogOpen(true);
  }

  function openEditDialog(template: PackingTemplateWithItems) {
    setEditingTemplate(template);
    setName(template.name);
    setDescription(template.description ?? "");
    setDraftItems(
      template.items.length > 0
        ? template.items.map((item) => ({
            category: item.category as PackingCategoryValue,
            name: item.name,
            quantity: item.quantity,
          }))
        : [{ category: "gear", name: "", quantity: 1 }],
    );
    setDialogOpen(true);
  }

  function addDraftRow() {
    setDraftItems((prev) => [
      ...prev,
      { category: "general", name: "", quantity: 1 },
    ]);
  }

  function removeDraftRow(index: number) {
    setDraftItems((prev) =>
      prev.length <= 1 ? prev : prev.filter((_, idx) => idx !== index),
    );
  }

  function updateDraftRow(
    index: number,
    patch: Partial<EditableTemplateItem>,
  ) {
    setDraftItems((prev) =>
      prev.map((row, idx) => (idx === index ? { ...row, ...patch } : row)),
    );
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedName = name.trim();
    if (!trimmedName) {
      toast.error("請輸入範本名稱");
      return;
    }

    const cleanedItems = draftItems
      .map((item, idx) => ({
        category: item.category,
        name: item.name.trim(),
        quantity: Math.max(1, Math.min(999, Math.floor(item.quantity) || 1)),
        sortOrder: idx,
      }))
      .filter((item) => item.name.length > 0);

    setIsSaving(true);
    try {
      const isEditing = Boolean(editingTemplate);
      const endpoint = isEditing
        ? `/api/packing-templates/${editingTemplate!.id}`
        : "/api/packing-templates";
      const method = isEditing ? "PATCH" : "POST";

      const res = await fetch(endpoint, {
        method,
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: trimmedName,
          description: description.trim() ? description.trim() : null,
          items: cleanedItems,
        }),
      });
      const json = (await res.json()) as {
        ok?: boolean;
        data?: { template: PackingTemplateWithItems };
        message?: string;
      };

      if (!res.ok || !json.ok || !json.data) {
        toast.error(json.message ?? "儲存打包範本失敗");
        return;
      }

      const saved = json.data.template;
      if (isEditing) {
        setTemplates((prev) =>
          prev.map((tpl) => (tpl.id === saved.id ? saved : tpl)),
        );
        toast.success(`已更新範本「${saved.name}」`);
      } else {
        setTemplates((prev) => [saved, ...prev]);
        toast.success(`已建立範本「${saved.name}」`);
      }

      setDialogOpen(false);
      router.refresh();
    } catch {
      toast.error("儲存打包範本時發生異常");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleDelete(template: PackingTemplateWithItems) {
    setBusyDeleteId(template.id);
    try {
      const res = await fetch(`/api/packing-templates/${template.id}`, {
        method: "DELETE",
      });
      const json = (await res.json()) as { ok?: boolean; message?: string };
      if (!res.ok || !json.ok) {
        toast.error(json.message ?? "刪除範本失敗");
        return;
      }
      setTemplates((prev) => prev.filter((tpl) => tpl.id !== template.id));
      toast.success(`已刪除範本「${template.name}」`);
      router.refresh();
    } catch {
      toast.error("刪除範本時發生異常");
    } finally {
      setBusyDeleteId(null);
    }
  }

  return (
    <>
      <div className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="font-mono text-xs text-muted-foreground tabular-nums">
            共 {templates.length} 套個人打包範本
          </span>
          <Button
            type="button"
            size="sm"
            data-testid="template-create-btn"
            onClick={openCreateDialog}
            className="min-h-[44px]"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>建立新範本</span>
          </Button>
        </div>

        {templates.length === 0 ? (
          <Card className="border-dashed border-border bg-card p-6 text-center">
            <p className="text-sm font-medium text-foreground">
              尚未建立任何打包範本
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              點擊上方「建立新範本」，或在任一旅程的打包頁將現有清單一鍵另存為範本。
            </p>
          </Card>
        ) : (
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            {templates.map((template) => {
              const isBusyDelete = busyDeleteId === template.id;
              return (
                <Card
                  key={template.id}
                  data-testid={`template-card-${template.id}`}
                  className="overflow-hidden border-border bg-card"
                >
                  <div className="flex items-center justify-between gap-2 border-b border-border bg-secondary/45 px-4 py-2.5">
                    <span className="inline-flex items-center gap-1.5 font-mono text-xs font-semibold text-foreground">
                      <Luggage className="h-3.5 w-3.5" aria-hidden="true" />
                      <span className="truncate">{template.name}</span>
                    </span>
                    <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
                      {template.items.length} 項
                    </span>
                  </div>

                  <div className="space-y-3 bg-surface p-4">
                    {template.description ? (
                      <p className="text-xs text-muted-foreground">
                        {template.description}
                      </p>
                    ) : null}

                    {template.items.length === 0 ? (
                      <p className="text-xs text-muted-foreground">
                        尚無項目
                      </p>
                    ) : (
                      <ul className="space-y-1.5">
                        {template.items.slice(0, 8).map((item) => {
                          const catMeta =
                            PACKING_CATEGORY_META[
                              item.category as PackingCategoryValue
                            ] ?? PACKING_CATEGORY_META.general;
                          return (
                            <li
                              key={item.id}
                              className="flex items-center justify-between gap-2 text-xs"
                            >
                              <div className="flex min-w-0 items-center gap-1.5">
                                <span
                                  style={{
                                    color: catMeta.cssVar,
                                    borderColor: `color-mix(in srgb, ${catMeta.cssVar} 45%, transparent)`,
                                  }}
                                  className="shrink-0 rounded-sm border px-1 py-0.5 font-mono text-[10px]"
                                >
                                  {catMeta.label}
                                </span>
                                <span className="truncate text-foreground">
                                  {item.name}
                                </span>
                              </div>
                              <span className="shrink-0 font-mono text-[11px] text-muted-foreground tabular-nums">
                                x{item.quantity}
                              </span>
                            </li>
                          );
                        })}
                        {template.items.length > 8 ? (
                          <li className="font-mono text-[11px] text-muted-foreground">
                            另有 {template.items.length - 8} 項…
                          </li>
                        ) : null}
                      </ul>
                    )}

                    <div className="boarding-perforation" />

                    <div className="flex items-center justify-end gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        data-testid={`template-edit-btn-${template.id}`}
                        onClick={() => openEditDialog(template)}
                        className="bg-card"
                      >
                        <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>編輯</span>
                      </Button>

                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        data-testid={`template-delete-btn-${template.id}`}
                        disabled={isBusyDelete}
                        onClick={() => handleDelete(template)}
                        className="border-destructive/40 bg-card text-destructive hover:bg-destructive/5 hover:text-destructive"
                      >
                        {isBusyDelete ? (
                          <Loader2
                            className="h-3.5 w-3.5 animate-spin"
                            aria-hidden="true"
                          />
                        ) : (
                          <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>刪除</span>
                      </Button>
                    </div>
                  </div>
                </Card>
              );
            })}
          </div>
        )}
      </div>

      <Dialog open={dialogOpen} onOpenChange={setDialogOpen}>
        <DialogContent className="max-h-[90vh] w-[calc(100vw-1.5rem)] max-w-lg overflow-y-auto">
          <DialogHeader>
            <DialogTitle>
              {editingTemplate ? "編輯打包範本" : "建立新打包範本"}
            </DialogTitle>
            <DialogDescription>
              自訂範本名稱與項目清單，之後可於任意旅程一鍵匯入。
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSave} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="template-name">範本名稱</Label>
              <Input
                id="template-name"
                data-testid="template-input-name"
                type="text"
                maxLength={100}
                required
                disabled={isSaving}
                placeholder="例：冬季雪國五天四夜標準裝備"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="template-desc">備註說明（選填）</Label>
              <Input
                id="template-desc"
                type="text"
                maxLength={240}
                disabled={isSaving}
                placeholder="例：適用 0°C 以下滑雪與城市行程"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
              />
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <Label>範本項目</Label>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  data-testid="template-add-row-btn"
                  disabled={isSaving}
                  onClick={addDraftRow}
                >
                  <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>新增一列</span>
                </Button>
              </div>

              <div className="space-y-2">
                {draftItems.map((row, idx) => (
                  <div
                    key={idx}
                    className="grid grid-cols-1 gap-2 rounded-sm border border-border bg-card p-2.5 sm:grid-cols-[120px_minmax(0,1fr)_72px_36px] sm:items-center"
                  >
                    <Select
                      disabled={isSaving}
                      value={row.category}
                      onValueChange={(val) =>
                        updateDraftRow(idx, {
                          category: val as PackingCategoryValue,
                        })
                      }
                    >
                      <SelectTrigger className="h-9 bg-surface text-xs">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {PACKING_CATEGORIES.map((cat) => (
                          <SelectItem key={cat} value={cat}>
                            {PACKING_CATEGORY_META[cat].label}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>

                    <Input
                      type="text"
                      maxLength={120}
                      disabled={isSaving}
                      data-testid={`template-row-name-${idx}`}
                      placeholder="項目名稱（例如：行動電源）"
                      value={row.name}
                      onChange={(e) =>
                        updateDraftRow(idx, { name: e.target.value })
                      }
                      className="h-9 bg-surface text-xs"
                    />

                    <Input
                      type="number"
                      min={1}
                      max={999}
                      disabled={isSaving}
                      data-testid={`template-row-qty-${idx}`}
                      value={String(row.quantity)}
                      onChange={(e) =>
                        updateDraftRow(idx, {
                          quantity: Number.parseInt(e.target.value, 10) || 1,
                        })
                      }
                      className="h-9 bg-surface font-mono text-xs tabular-nums"
                    />

                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={isSaving || draftItems.length <= 1}
                      aria-label="移除此列"
                      onClick={() => removeDraftRow(idx)}
                      className="h-9 w-9 text-muted-foreground hover:text-destructive"
                    >
                      <X className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  </div>
                ))}
              </div>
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
                data-testid="template-submit-btn"
                disabled={isSaving}
              >
                {isSaving ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : null}
                <span>{editingTemplate ? "儲存變更" : "建立範本"}</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
