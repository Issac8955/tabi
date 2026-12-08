"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { createId } from "@paralleldrive/cuid2";
import {
  Bookmark,
  Copy,
  ExternalLink,
  Loader2,
  Pencil,
  Phone,
  Plus,
  ShieldAlert,
  Trash2,
  UtensilsCrossed,
} from "lucide-react";
import { toast } from "sonner";
import { updateTripEmergencyAndLinksAction } from "@/actions/trips";
import { Button } from "@/components/ui/button";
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
import { Textarea } from "@/components/ui/textarea";
import type { EmergencyInfo, QuickLinkItem } from "@/db/schema";
import { buildSafeTelHref, isValidLocalPhone } from "@/lib/itinerary-ops";
import { isSafeHttpUrl } from "@/lib/maps";

export type EmergencyModalTab = "emergency" | "links";

interface EmergencyCardDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  initialTab?: EmergencyModalTab;
  tripId?: string;
  tripTitle: string;
  destination: string;
  canEdit?: boolean;
  isOnline?: boolean;
  emergencyInfo: EmergencyInfo | null;
  quickLinks: QuickLinkItem[];
}

interface EmergencyFormState {
  insurancePolicyNumber: string;
  insurance24hHotline: string;
  localMedicalPhone: string;
  localPolicePhone: string;
  consulatePhone: string;
  dietaryRestrictionsNote: string;
}

function buildEmergencyFormState(
  info: EmergencyInfo | null,
): EmergencyFormState {
  return {
    insurancePolicyNumber: info?.insurancePolicyNumber ?? "",
    insurance24hHotline: info?.insurance24hHotline ?? "",
    localMedicalPhone: info?.localMedicalPhone ?? "",
    localPolicePhone: info?.localPolicePhone ?? "",
    consulatePhone: info?.consulatePhone ?? "",
    dietaryRestrictionsNote: info?.dietaryRestrictionsNote ?? "",
  };
}

export function EmergencyCardDialog({
  open,
  onOpenChange,
  initialTab = "emergency",
  tripId,
  tripTitle,
  destination,
  canEdit = false,
  isOnline = true,
  emergencyInfo,
  quickLinks,
}: EmergencyCardDialogProps) {
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<EmergencyModalTab>(initialTab);
  const [isEditing, setIsEditing] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const wasOpenRef = useRef(false);
  const [form, setForm] = useState<EmergencyFormState>(() =>
    buildEmergencyFormState(emergencyInfo),
  );
  const [linksDraft, setLinksDraft] = useState<QuickLinkItem[]>(() => quickLinks);

  useEffect(() => {
    if (open && !wasOpenRef.current) {
      setActiveTab(initialTab);
      setIsEditing(false);
      setErrorMessage(null);
      setForm(buildEmergencyFormState(emergencyInfo));
      setLinksDraft(quickLinks);
    } else if (!open && wasOpenRef.current) {
      setIsEditing(false);
      setErrorMessage(null);
    } else if (open && !isEditing) {
      setForm(buildEmergencyFormState(emergencyInfo));
      setLinksDraft(quickLinks);
    }
    wasOpenRef.current = open;
  }, [open, initialTab, isEditing, emergencyInfo, quickLinks]);

  const phoneEntries = [
    {
      key: "insurance24hHotline",
      label: "24 小時保險支援熱線",
      value: emergencyInfo?.insurance24hHotline ?? null,
    },
    {
      key: "localMedicalPhone",
      label: "當地醫療／救護車",
      value: emergencyInfo?.localMedicalPhone ?? null,
    },
    {
      key: "localPolicePhone",
      label: "當地報警電話",
      value: emergencyInfo?.localPolicePhone ?? null,
    },
    {
      key: "consulatePhone",
      label: "領事館／駐外辦事處",
      value: emergencyInfo?.consulatePhone ?? null,
    },
  ] as const;

  const hasEmergencyData = Boolean(
    emergencyInfo?.insurancePolicyNumber ||
      emergencyInfo?.insurance24hHotline ||
      emergencyInfo?.localMedicalPhone ||
      emergencyInfo?.localPolicePhone ||
      emergencyInfo?.consulatePhone ||
      emergencyInfo?.dietaryRestrictionsNote,
  );

  async function handleCopyPolicy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      toast.success(`已複製保險單號 ${value}`);
    } catch {
      toast.error("無法存取剪貼簿，請手動複製。");
    }
  }

  function handleAddQuickLinkRow() {
    setLinksDraft((prev) => [
      ...prev,
      { id: createId(), title: "", url: "", note: null },
    ]);
  }

  function handleRemoveQuickLinkRow(id: string) {
    setLinksDraft((prev) => prev.filter((item) => item.id !== id));
  }

  function handleUpdateQuickLinkRow(
    id: string,
    patch: Partial<QuickLinkItem>,
  ) {
    setLinksDraft((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    );
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!tripId) return;

    setErrorMessage(null);

    // Client-side pre-check so immediate error feedback shows inline before Server Action roundtrip too.
    const phoneChecks: Array<[string, string]> = [
      ["24 小時保險支援熱線", form.insurance24hHotline],
      ["當地醫療電話", form.localMedicalPhone],
      ["當地報警電話", form.localPolicePhone],
      ["領事館電話", form.consulatePhone],
    ];
    for (const [label, val] of phoneChecks) {
      const trimmed = val.trim();
      if (trimmed && !isValidLocalPhone(trimmed)) {
        setErrorMessage(
          `${label}僅限數字、+、-、空白與括號（3–32 碼，至少 3 位數字）`,
        );
        return;
      }
    }

    const nonEmptyLinks = linksDraft.filter(
      (item) => item.title.trim() || item.url.trim(),
    );
    for (const link of nonEmptyLinks) {
      if (!link.title.trim()) {
        setErrorMessage("請填寫常用連結標題");
        return;
      }
      if (!isSafeHttpUrl(link.url.trim())) {
        setErrorMessage("常用連結僅允許 http:// 或 https:// 開頭的合法網址");
        return;
      }
    }

    setIsSaving(true);
    try {
      const result = await updateTripEmergencyAndLinksAction(tripId, {
        emergencyInfo: {
          insurancePolicyNumber: form.insurancePolicyNumber || null,
          insurance24hHotline: form.insurance24hHotline || null,
          localMedicalPhone: form.localMedicalPhone || null,
          localPolicePhone: form.localPolicePhone || null,
          consulatePhone: form.consulatePhone || null,
          dietaryRestrictionsNote: form.dietaryRestrictionsNote || null,
        },
        quickLinks:
          nonEmptyLinks.length > 0
            ? nonEmptyLinks.map((item) => ({
                id: item.id || createId(),
                title: item.title.trim(),
                url: item.url.trim(),
                note: item.note?.trim() || null,
              }))
            : null,
      });

      if (!result.ok) {
        setErrorMessage(result.message);
        toast.error(result.message);
        return;
      }

      toast.success("已更新緊急小卡與常用連結");
      setIsEditing(false);
      router.refresh();
    } catch {
      const msg = "更新緊急資訊時發生異常，請稍後再試。";
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] w-[calc(100vw-1.5rem)] max-w-xl overflow-y-auto">
        <DialogHeader>
          <div className="flex flex-wrap items-center justify-between gap-2 pr-6">
            <DialogTitle className="inline-flex items-center gap-2 text-base sm:text-lg">
              <ShieldAlert
                className="h-4 w-4 text-[color:var(--stamp-food)]"
                aria-hidden="true"
              />
              <span>緊急支援卡與常用連結</span>
            </DialogTitle>

            {canEdit && tripId && !isEditing ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!isOnline}
                onClick={() => {
                  setErrorMessage(null);
                  setIsEditing(true);
                }}
                className="h-7 gap-1 px-2.5 text-xs"
              >
                <Pencil className="h-3 w-3" aria-hidden="true" />
                <span>編輯資訊</span>
              </Button>
            ) : null}
          </div>
          <DialogDescription>
            {tripTitle} · {destination}（支援離線瀏覽與一鍵撥號）
          </DialogDescription>
        </DialogHeader>

        {/* Tabs */}
        <div className="grid grid-cols-2 gap-1.5 rounded-md border border-border bg-card p-1">
          <Button
            type="button"
            size="sm"
            variant={activeTab === "emergency" ? "default" : "ghost"}
            onClick={() => setActiveTab("emergency")}
            className="h-8 gap-1.5 text-xs"
          >
            <ShieldAlert className="h-3.5 w-3.5" aria-hidden="true" />
            <span>緊急小卡</span>
          </Button>
          <Button
            type="button"
            size="sm"
            variant={activeTab === "links" ? "default" : "ghost"}
            onClick={() => setActiveTab("links")}
            className="h-8 gap-1.5 text-xs"
          >
            <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
            <span>常用連結（{quickLinks.length}）</span>
          </Button>
        </div>

        {isEditing ? (
          <form onSubmit={handleSave} noValidate className="space-y-4">
            {errorMessage ? (
              <div
                role="alert"
                className="rounded-sm border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive"
              >
                {errorMessage}
              </div>
            ) : null}

            {activeTab === "emergency" ? (
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div className="space-y-1.5">
                    <Label htmlFor="emergency-policy">旅遊保險單號</Label>
                    <Input
                      id="emergency-policy"
                      type="text"
                      placeholder="例如：TRV-2026-889911"
                      maxLength={100}
                      disabled={isSaving}
                      value={form.insurancePolicyNumber}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          insurancePolicyNumber: e.target.value,
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="emergency-hotline">24 小時保險熱線</Label>
                    <Input
                      id="emergency-hotline"
                      type="tel"
                      placeholder="+852-2123-4567"
                      maxLength={32}
                      disabled={isSaving}
                      value={form.insurance24hHotline}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          insurance24hHotline: e.target.value,
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="emergency-medical">當地緊急醫療／救護</Label>
                    <Input
                      id="emergency-medical"
                      type="tel"
                      placeholder="119 或 +81-3-..."
                      maxLength={32}
                      disabled={isSaving}
                      value={form.localMedicalPhone}
                      onChange={(e) =>
                        setForm({
                          ...form,
                          localMedicalPhone: e.target.value,
                        })
                      }
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="emergency-police">當地報警電話</Label>
                    <Input
                      id="emergency-police"
                      type="tel"
                      placeholder="110"
                      maxLength={32}
                      disabled={isSaving}
                      value={form.localPolicePhone}
                      onChange={(e) =>
                        setForm({ ...form, localPolicePhone: e.target.value })
                      }
                    />
                  </div>
                  <div className="space-y-1.5 sm:col-span-2">
                    <Label htmlFor="emergency-consulate">
                      領事館／駐外代表處緊急聯絡電話
                    </Label>
                    <Input
                      id="emergency-consulate"
                      type="tel"
                      placeholder="+81-3-3280-7811"
                      maxLength={32}
                      disabled={isSaving}
                      value={form.consulatePhone}
                      onChange={(e) =>
                        setForm({ ...form, consulatePhone: e.target.value })
                      }
                    />
                  </div>
                </div>

                <div className="space-y-1.5">
                  <Label htmlFor="emergency-dietary">
                    飲食忌口／過敏醫療備忘卡（可於餐廳出示）
                  </Label>
                  <Textarea
                    id="emergency-dietary"
                    placeholder="例如：對花生、甲殼類海鮮過敏；同行有長者不吃生食"
                    maxLength={500}
                    disabled={isSaving}
                    value={form.dietaryRestrictionsNote}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        dietaryRestrictionsNote: e.target.value,
                      })
                    }
                  />
                </div>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs text-muted-foreground">
                    例如 Visit Japan Web、K-ETA、JR 預約頁（僅限 http:// 或 https://）。
                  </p>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={isSaving || linksDraft.length >= 30}
                    onClick={handleAddQuickLinkRow}
                    className="h-7 shrink-0 gap-1 px-2 text-xs"
                  >
                    <Plus className="h-3 w-3" aria-hidden="true" />
                    <span>新增連結</span>
                  </Button>
                </div>

                {linksDraft.length === 0 ? (
                  <div className="rounded-md border border-dashed border-border bg-card px-4 py-6 text-center text-xs text-muted-foreground">
                    尚未新增任何常用連結，點擊右上角「新增連結」。
                  </div>
                ) : (
                  <div className="space-y-2.5">
                    {linksDraft.map((link, idx) => (
                      <div
                        key={link.id}
                        className="space-y-2 rounded-md border border-border bg-card p-3"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[11px] font-semibold text-muted-foreground">
                            LINK #{idx + 1}
                          </span>
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={isSaving}
                            onClick={() => handleRemoveQuickLinkRow(link.id)}
                            className="h-6 px-2 text-xs text-destructive"
                          >
                            <Trash2 className="h-3 w-3" aria-hidden="true" />
                            <span>移除</span>
                          </Button>
                        </div>

                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <Input
                            type="text"
                            aria-label={`連結標題 ${idx + 1}`}
                            placeholder="例如：Visit Japan Web"
                            maxLength={80}
                            disabled={isSaving}
                            value={link.title}
                            onChange={(e) =>
                              handleUpdateQuickLinkRow(link.id, {
                                title: e.target.value,
                              })
                            }
                          />
                          <Input
                            type="text"
                            aria-label={`連結網址 ${idx + 1}`}
                            placeholder="https://vjw-lp.digital.go.jp/"
                            maxLength={2048}
                            disabled={isSaving}
                            value={link.url}
                            onChange={(e) =>
                              handleUpdateQuickLinkRow(link.id, {
                                url: e.target.value,
                              })
                            }
                          />
                        </div>
                        <Input
                          type="text"
                          aria-label={`連結備註 ${idx + 1}`}
                          placeholder="備註（可選，例如：海關 QR 登入頁）"
                          maxLength={160}
                          disabled={isSaving}
                          value={link.note ?? ""}
                          onChange={(e) =>
                            handleUpdateQuickLinkRow(link.id, {
                              note: e.target.value || null,
                            })
                          }
                        />
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={isSaving}
                onClick={() => {
                  setIsEditing(false);
                  setErrorMessage(null);
                  setForm(buildEmergencyFormState(emergencyInfo));
                  setLinksDraft(quickLinks);
                }}
              >
                取消
              </Button>
              <Button type="submit" disabled={isSaving}>
                {isSaving ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : null}
                <span>儲存設定</span>
              </Button>
            </DialogFooter>
          </form>
        ) : activeTab === "emergency" ? (
          <div className="space-y-3" data-testid="emergency-card-view">
            {!hasEmergencyData ? (
              <div className="rounded-md border border-dashed border-border bg-card px-4 py-8 text-center text-xs text-muted-foreground">
                尚未填寫旅程緊急電話、保險單號或飲食忌口資訊。
                {canEdit ? " 點擊右上方「編輯資訊」即可快速建立。" : ""}
              </div>
            ) : (
              <>
                {emergencyInfo?.insurancePolicyNumber ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-card px-3.5 py-2.5">
                    <div className="min-w-0">
                      <span className="block font-mono text-[10px] text-muted-foreground uppercase">
                        INSURANCE POLICY
                      </span>
                      <span className="break-all font-mono text-sm font-bold text-foreground">
                        {emergencyInfo.insurancePolicyNumber}
                      </span>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() =>
                        handleCopyPolicy(emergencyInfo.insurancePolicyNumber!)
                      }
                      className="h-7 shrink-0 gap-1 px-2 text-xs"
                    >
                      <Copy className="h-3 w-3" aria-hidden="true" />
                      <span>複製保單號</span>
                    </Button>
                  </div>
                ) : null}

                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {phoneEntries.map((entry) => {
                    if (!entry.value) return null;
                    const telHref = buildSafeTelHref(entry.value);
                    return (
                      <div
                        key={entry.key}
                        className="flex items-center justify-between gap-2 rounded-md border border-border bg-card px-3 py-2.5"
                      >
                        <div className="min-w-0">
                          <span className="block text-[11px] text-muted-foreground">
                            {entry.label}
                          </span>
                          <span className="block truncate font-mono text-sm font-semibold text-foreground tabular-nums">
                            {entry.value}
                          </span>
                        </div>
                        {telHref ? (
                          <Button
                            asChild
                            size="sm"
                            variant="outline"
                            className="h-8 shrink-0 gap-1 bg-surface px-2.5 text-xs"
                          >
                            <a href={telHref}>
                              <Phone className="h-3 w-3" aria-hidden="true" />
                              <span>撥號</span>
                            </a>
                          </Button>
                        ) : null}
                      </div>
                    );
                  })}
                </div>

                {emergencyInfo?.dietaryRestrictionsNote ? (
                  <div className="space-y-1.5 rounded-md border border-border bg-card p-3.5">
                    <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                      <UtensilsCrossed
                        className="h-3.5 w-3.5 text-[color:var(--stamp-food)]"
                        aria-hidden="true"
                      />
                      <span>飲食忌口與過敏備忘卡</span>
                    </div>
                    <p className="break-words text-sm leading-relaxed text-foreground">
                      {emergencyInfo.dietaryRestrictionsNote}
                    </p>
                  </div>
                ) : null}
              </>
            )}
          </div>
        ) : (
          <div className="space-y-2.5" data-testid="quick-links-view">
            {quickLinks.length === 0 ? (
              <div className="rounded-md border border-dashed border-border bg-card px-4 py-8 text-center text-xs text-muted-foreground">
                尚未設定常用連結（如入境填報、鐵路訂票或包車聯繫頁）。
                {canEdit ? " 點擊右上方「編輯資訊」即可新增。" : ""}
              </div>
            ) : (
              quickLinks
                .filter((item) => isSafeHttpUrl(item.url))
                .map((item) => (
                  <a
                    key={item.id}
                    href={item.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-between gap-3 rounded-md border border-border bg-card px-3.5 py-2.5 transition-colors hover:border-foreground"
                  >
                    <div className="min-w-0">
                      <p className="truncate text-sm font-semibold text-foreground">
                        {item.title}
                      </p>
                      {item.note ? (
                        <p className="truncate text-xs text-muted-foreground">
                          {item.note}
                        </p>
                      ) : (
                        <p className="truncate font-mono text-[11px] text-muted-foreground">
                          {item.url}
                        </p>
                      )}
                    </div>
                    <ExternalLink
                      className="h-4 w-4 shrink-0 text-muted-foreground"
                      aria-hidden="true"
                    />
                  </a>
                ))
            )}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
