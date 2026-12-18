"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  BookmarkPlus,
  CalendarClock,
  CheckSquare,
  Copy,
  FileDown,
  Loader2,
  Lock,
  Luggage,
  Plus,
  Square,
  Trash2,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import {
  copyPackingTemplateAction,
  createPackingItemAction,
  deletePackingItemAction,
  togglePackingItemAction,
  updatePackingItemAction,
} from "@/actions/packing";
import { DepartureReadinessBanner } from "@/components/packing/departure-readiness-banner";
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
import type { PackingCategory, PackingScope } from "@/db/schema";
import { useOnlineStatus } from "@/hooks/use-online-status";
import {
  PACKING_CATEGORIES,
  PACKING_CATEGORY_META,
  type PackingCategoryValue,
} from "@/lib/constants";
import {
  computeTripReadiness,
  getDueDateUrgency,
  getTodayIsoInTripTimezone,
} from "@/lib/trip-readiness";
import { cn } from "@/lib/utils";
import type { PackingItemDetail, TripPackingOverview } from "@/services/packing";
import type { PackingTemplateWithItems } from "@/services/packing-templates";

interface TripPackingWorkspaceProps {
  overview: TripPackingOverview;
  packingTemplates?: PackingTemplateWithItems[];
}

const NO_ASSIGNEE = "__unassigned__";

export function TripPackingWorkspace({
  overview,
  packingTemplates = [],
}: TripPackingWorkspaceProps) {
  const router = useRouter();
  const isOnline = useOnlineStatus();
  const isArchived = Boolean(overview.trip.archivedAt);
  const [activeScope, setActiveScope] = useState<PackingScope>("personal");
  const [categoryFilter, setCategoryFilter] = useState<"all" | PackingCategory>(
    "all",
  );
  const [sharedKindFilter, setSharedKindFilter] = useState<
    "all" | "gear" | "todo"
  >("all");
  const [assignedToMeOnly, setAssignedToMeOnly] = useState(false);
  const [itemsState, setItemsState] = useState<PackingItemDetail[]>(
    overview.items,
  );

  useEffect(() => {
    setItemsState(overview.items);
  }, [overview.items]);

  // Add item form state
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<PackingCategoryValue>("gear");
  const [quantity, setQuantity] = useState("1");
  const [isTodo, setIsTodo] = useState(false);
  const [assigneeUserId, setAssigneeUserId] = useState(NO_ASSIGNEE);
  const [dueDate, setDueDate] = useState("");
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [busyItemId, setBusyItemId] = useState<string | null>(null);

  // Copy template modal state
  const [copyOpen, setCopyOpen] = useState(false);
  const [selectedSourceTripId, setSelectedSourceTripId] = useState(
    overview.copyableTrips[0]?.id ?? "",
  );
  const [isCopying, setIsCopying] = useState(false);

  // Reusable personal packing templates state
  const [saveTemplateOpen, setSaveTemplateOpen] = useState(false);
  const [templateName, setTemplateName] = useState("");
  const [templateDesc, setTemplateDesc] = useState("");
  const [saveIncludeScope, setSaveIncludeScope] = useState<
    "all_visible" | "personal" | "shared"
  >("all_visible");
  const [isSavingTemplate, setIsSavingTemplate] = useState(false);

  const [importTemplateOpen, setImportTemplateOpen] = useState(false);
  const [selectedTemplateId, setSelectedTemplateId] = useState(
    packingTemplates[0]?.id ?? "",
  );
  const [importTargetScope, setImportTargetScope] =
    useState<PackingScope>("personal");
  const [isImportingTemplate, setIsImportingTemplate] = useState(false);

  const canManageShared =
    !isArchived && (overview.role === "owner" || overview.role === "editor");
  const canAddInCurrentScope =
    !isArchived && (activeScope === "personal" || canManageShared);

  const todayIso = useMemo(
    () => getTodayIsoInTripTimezone(overview.trip.timezone),
    [overview.trip.timezone],
  );

  const readiness = useMemo(
    () =>
      computeTripReadiness({
        items: itemsState,
        currentUserId: overview.currentUserId,
        todayIso,
      }),
    [itemsState, overview.currentUserId, todayIso],
  );

  const personalItems = useMemo(
    () => itemsState.filter((item) => item.scope === "personal"),
    [itemsState],
  );
  const sharedItems = useMemo(
    () => itemsState.filter((item) => item.scope === "shared"),
    [itemsState],
  );

  const scopeItems = activeScope === "personal" ? personalItems : sharedItems;

  const filteredItems = useMemo(() => {
    return scopeItems.filter((item) => {
      if (categoryFilter !== "all" && item.category !== categoryFilter) {
        return false;
      }
      if (activeScope === "shared") {
        if (sharedKindFilter === "todo" && !item.isTodo) return false;
        if (sharedKindFilter === "gear" && item.isTodo) return false;
        if (
          assignedToMeOnly &&
          item.assigneeUserId !== overview.currentUserId
        ) {
          return false;
        }
      }
      return true;
    });
  }, [
    scopeItems,
    categoryFilter,
    activeScope,
    sharedKindFilter,
    assignedToMeOnly,
    overview.currentUserId,
  ]);

  const checkedCount = useMemo(
    () => scopeItems.filter((item) => item.isChecked).length,
    [scopeItems],
  );

  async function handleAddItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isOnline) {
      toast.error("目前為離線模式，無法新增項目。");
      return;
    }
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      toast.error("請輸入裝備或待辦名稱");
      return;
    }

    const qty = Math.max(1, Math.min(999, Number.parseInt(quantity, 10) || 1));

    setIsSubmitting(true);
    try {
      const result = await createPackingItemAction(overview.trip.id, {
        scope: activeScope,
        category,
        title: trimmedTitle,
        quantity: qty,
        isTodo: activeScope === "shared" ? isTodo : false,
        assigneeUserId:
          activeScope === "shared" && assigneeUserId !== NO_ASSIGNEE
            ? assigneeUserId
            : null,
        dueDate:
          activeScope === "shared" && dueDate.trim().length > 0
            ? dueDate.trim()
            : null,
      });

      if (!result.ok) {
        toast.error(result.message);
        return;
      }

      setItemsState((prev) => [...prev, result.data.item]);
      setTitle("");
      setQuantity("1");
      setIsTodo(false);
      setAssigneeUserId(NO_ASSIGNEE);
      setDueDate("");
      toast.success(
        activeScope === "personal"
          ? "已加入個人裝備清單"
          : isTodo
            ? "已加入團隊行前待辦"
            : "已加入團隊共用裝備",
      );
      router.refresh();
    } catch {
      toast.error("新增打包項目時發生異常，請稍後再試。");
    } finally {
      setIsSubmitting(false);
    }
  }

  function canToggleItem(item: PackingItemDetail): boolean {
    if (!isOnline || isArchived) return false;
    if (item.scope === "personal") {
      return item.ownerUserId === overview.currentUserId;
    }
    return canManageShared || item.assigneeUserId === overview.currentUserId;
  }

  function canDeleteItem(item: PackingItemDetail): boolean {
    if (!isOnline || isArchived) return false;
    if (item.scope === "personal") {
      return item.ownerUserId === overview.currentUserId;
    }
    return canManageShared;
  }

  async function handleToggleItem(item: PackingItemDetail) {
    if (!canToggleItem(item)) {
      toast.error("目前身份無法變更此項目的完成狀態");
      return;
    }

    setBusyItemId(item.id);
    try {
      const result = await togglePackingItemAction(
        overview.trip.id,
        item.id,
        !item.isChecked,
      );
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      setItemsState((prev) =>
        prev.map((row) => (row.id === item.id ? result.data.item : row)),
      );
      router.refresh();
    } catch {
      toast.error("更新勾選狀態失敗，請稍後再試。");
    } finally {
      setBusyItemId(null);
    }
  }

  async function handleDeleteItem(item: PackingItemDetail) {
    if (!canDeleteItem(item)) {
      toast.error("目前身份無法刪除此項目");
      return;
    }

    setBusyItemId(item.id);
    try {
      const result = await deletePackingItemAction(overview.trip.id, item.id);
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      setItemsState((prev) => prev.filter((row) => row.id !== item.id));
      toast.success(`已移除「${item.title}」`);
      router.refresh();
    } catch {
      toast.error("刪除打包項目失敗，請稍後再試。");
    } finally {
      setBusyItemId(null);
    }
  }

  async function handleUpdateAssignment(
    item: PackingItemDetail,
    nextAssigneeUserId: string | null,
    nextDueDate: string | null,
  ) {
    if (!canManageShared || !isOnline || item.scope !== "shared") {
      return;
    }

    setBusyItemId(item.id);
    try {
      const result = await updatePackingItemAction(overview.trip.id, item.id, {
        assigneeUserId: nextAssigneeUserId,
        dueDate: nextDueDate,
      });
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      setItemsState((prev) =>
        prev.map((row) => (row.id === item.id ? result.data.item : row)),
      );
      router.refresh();
    } catch {
      toast.error("更新任務指派失敗，請稍後再試。");
    } finally {
      setBusyItemId(null);
    }
  }

  async function handleCopyTemplate() {
    if (!isOnline) {
      toast.error("目前為離線模式，無法複製既有旅程打包結構。");
      return;
    }
    if (!selectedSourceTripId) {
      toast.error("請選擇要匯入的來源旅程");
      return;
    }

    setIsCopying(true);
    try {
      const result = await copyPackingTemplateAction(overview.trip.id, {
        sourceTripId: selectedSourceTripId,
      });
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      if (result.data.copiedCount === 0) {
        toast.info("所選旅程目前沒有可複製的個人或團隊項目。");
      } else {
        toast.success(`已複製 ${result.data.copiedCount} 筆打包項目到此旅程`);
      }
      setCopyOpen(false);
      router.refresh();
    } catch {
      toast.error("複製打包結構時發生異常，請稍後再試。");
    } finally {
      setIsCopying(false);
    }
  }

  async function handleSaveAsTemplate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isOnline) {
      toast.error("目前為離線模式，無法另存打包範本。");
      return;
    }
    const trimmedName = templateName.trim();
    if (!trimmedName) {
      toast.error("請輸入新範本名稱");
      return;
    }

    setIsSavingTemplate(true);
    try {
      const res = await fetch(
        `/api/trips/${overview.trip.id}/packing/save-as-template`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            name: trimmedName,
            description: templateDesc.trim() ? templateDesc.trim() : null,
            includeScope: saveIncludeScope,
          }),
        },
      );
      const json = (await res.json()) as { ok?: boolean; message?: string };
      if (!res.ok || !json.ok) {
        toast.error(json.message ?? "另存打包範本失敗");
        return;
      }
      toast.success(`已另存為個人打包範本「${trimmedName}」`);
      setSaveTemplateOpen(false);
      setTemplateName("");
      setTemplateDesc("");
      router.refresh();
    } catch {
      toast.error("另存打包範本時發生異常，請稍後再試。");
    } finally {
      setIsSavingTemplate(false);
    }
  }

  async function handleImportFromTemplate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isOnline || isArchived) {
      toast.error("目前無法匯入打包範本。");
      return;
    }
    if (!selectedTemplateId) {
      toast.error("請選擇要匯入的打包範本");
      return;
    }

    setIsImportingTemplate(true);
    try {
      const res = await fetch(
        `/api/trips/${overview.trip.id}/packing/import-template`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            templateId: selectedTemplateId,
            targetScope: importTargetScope,
          }),
        },
      );
      const json = (await res.json()) as {
        ok?: boolean;
        data?: { importedCount: number };
        message?: string;
      };
      if (!res.ok || !json.ok || !json.data) {
        toast.error(json.message ?? "匯入打包範本失敗");
        return;
      }
      toast.success(`已從範本匯入 ${json.data.importedCount} 項打包裝備`);
      setImportTemplateOpen(false);
      router.refresh();
    } catch {
      toast.error("匯入打包範本時發生異常，請稍後再試。");
    } finally {
      setIsImportingTemplate(false);
    }
  }

  return (
    <>
      <div className="space-y-5">
        <DepartureReadinessBanner
          tripId={overview.trip.id}
          readiness={readiness}
          assignedToMeFilterActive={
            activeScope === "shared" && assignedToMeOnly
          }
          onToggleAssignedToMe={() => {
            if (activeScope !== "shared") {
              setActiveScope("shared");
              setSharedKindFilter("todo");
              setAssignedToMeOnly(true);
            } else {
              setAssignedToMeOnly((prev) => !prev);
            }
          }}
        />

        {/* Top Scope Switcher & Copy Template Action */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1 rounded-md border border-border bg-card p-1">
            <Button
              type="button"
              size="sm"
              variant={activeScope === "personal" ? "default" : "ghost"}
              onClick={() => {
                setActiveScope("personal");
                setCategoryFilter("all");
              }}
              className="h-8 gap-1.5 px-3 text-xs"
            >
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>個人裝備（僅自己可見 · {personalItems.length}）</span>
            </Button>

            <Button
              type="button"
              size="sm"
              variant={activeScope === "shared" ? "default" : "ghost"}
              onClick={() => {
                setActiveScope("shared");
                setCategoryFilter("all");
              }}
              className="h-8 gap-1.5 px-3 text-xs"
            >
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              <span>團隊共用＋行前待辦（{sharedItems.length}）</span>
            </Button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {overview.items.length > 0 ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="save-as-template-btn"
                disabled={!isOnline}
                onClick={() => {
                  setTemplateName(`${overview.trip.title} 打包範本`);
                  setSaveTemplateOpen(true);
                }}
                className="h-8 gap-1.5 bg-surface px-3 text-xs"
              >
                <BookmarkPlus className="h-3.5 w-3.5" aria-hidden="true" />
                <span>另存為範本</span>
              </Button>
            ) : null}

            {canManageShared ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                data-testid="import-template-btn"
                disabled={!isOnline}
                onClick={() => {
                  setSelectedTemplateId(packingTemplates[0]?.id ?? "");
                  setImportTemplateOpen(true);
                }}
                className="h-8 gap-1.5 bg-surface px-3 text-xs"
              >
                <FileDown className="h-3.5 w-3.5" aria-hidden="true" />
                <span>從範本匯入</span>
              </Button>
            ) : null}

            {canManageShared && overview.copyableTrips.length > 0 ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!isOnline}
                onClick={() => {
                  setSelectedSourceTripId(overview.copyableTrips[0]?.id ?? "");
                  setCopyOpen(true);
                }}
                className="h-8 gap-1.5 bg-surface px-3 text-xs"
              >
                <Copy className="h-3.5 w-3.5" aria-hidden="true" />
                <span>從既有旅程複製打包結構</span>
              </Button>
            ) : null}
          </div>
        </div>

        {/* Scope Banner & Progress */}
        <Card className="overflow-hidden border-border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border bg-secondary/45 px-4 py-2.5 text-xs">
            <span className="font-mono font-semibold text-foreground">
              {activeScope === "personal"
                ? "PERSONAL LUGGAGE TAG · 私人裝備（同團成員不可見）"
                : "TEAM GEAR & PRE-TRIP TODO · 團隊共用與行前準備"}
            </span>
            <span className="font-mono text-muted-foreground tabular-nums">
              已完成 {checkedCount} / {scopeItems.length}
            </span>
          </div>

          <div className="space-y-3 bg-surface p-4">
            {/* Shared Sub-filter + Category Filters */}
            <div className="flex flex-wrap items-center gap-1.5">
              {activeScope === "shared" ? (
                <>
                  {(
                    [
                      { key: "all", label: "全部共用" },
                      { key: "gear", label: "共用裝備" },
                      { key: "todo", label: "行前待辦" },
                    ] as const
                  ).map((sub) => (
                    <Button
                      key={sub.key}
                      type="button"
                      size="sm"
                      variant={
                        sharedKindFilter === sub.key ? "default" : "outline"
                      }
                      onClick={() => setSharedKindFilter(sub.key)}
                      className={cn(
                        "h-7 px-2.5 text-xs",
                        sharedKindFilter !== sub.key && "bg-card",
                      )}
                    >
                      {sub.label}
                    </Button>
                  ))}
                  <span className="mx-1 h-4 w-px bg-border" aria-hidden="true" />
                </>
              ) : null}

              <Button
                type="button"
                size="sm"
                variant={categoryFilter === "all" ? "secondary" : "outline"}
                onClick={() => setCategoryFilter("all")}
                className="h-7 px-2.5 text-xs"
              >
                全部分類
              </Button>
              {PACKING_CATEGORIES.map((cat) => {
                const count = scopeItems.filter((i) => i.category === cat).length;
                if (count === 0) return null;
                return (
                  <Button
                    key={cat}
                    type="button"
                    size="sm"
                    variant={categoryFilter === cat ? "secondary" : "outline"}
                    onClick={() => setCategoryFilter(cat)}
                    className="h-7 px-2.5 text-xs tabular-nums"
                  >
                    {PACKING_CATEGORY_META[cat].label}（{count}）
                  </Button>
                );
              })}
            </div>

            {/* Quick Add Form */}
            {canAddInCurrentScope ? (
              <form
                onSubmit={handleAddItem}
                className="space-y-2.5 rounded-md border border-dashed border-border bg-card p-3"
              >
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-12">
                  <div className="sm:col-span-6">
                    <Label htmlFor="packing-title" className="sr-only">
                      項目名稱
                    </Label>
                    <Input
                      id="packing-title"
                      type="text"
                      placeholder={
                        activeScope === "personal"
                          ? "例如：防雪靴、護照正本、備用相機電池"
                          : "例如：Wifi 蛋租借領取、日本電壓轉接頭 x2"
                      }
                      maxLength={120}
                      disabled={isSubmitting || !isOnline}
                      value={title}
                      onChange={(e) => setTitle(e.target.value)}
                    />
                  </div>

                  <div className="sm:col-span-3">
                    <Label htmlFor="packing-category" className="sr-only">
                      分類
                    </Label>
                    <Select
                      disabled={isSubmitting || !isOnline}
                      value={category}
                      onValueChange={(v) =>
                        setCategory(v as PackingCategoryValue)
                      }
                    >
                      <SelectTrigger id="packing-category">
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
                  </div>

                  <div className="sm:col-span-3">
                    <Label htmlFor="packing-qty" className="sr-only">
                      數量
                    </Label>
                    <Input
                      id="packing-qty"
                      type="number"
                      min={1}
                      max={999}
                      disabled={isSubmitting || !isOnline}
                      value={quantity}
                      onChange={(e) => setQuantity(e.target.value)}
                      className="font-mono tabular-nums"
                    />
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  {activeScope === "shared" ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        size="sm"
                        variant={isTodo ? "default" : "outline"}
                        disabled={isSubmitting || !isOnline}
                        onClick={() => setIsTodo((prev) => !prev)}
                        className="h-8 gap-1.5 text-xs"
                      >
                        {isTodo ? (
                          <CheckSquare className="h-3.5 w-3.5" aria-hidden="true" />
                        ) : (
                          <Square className="h-3.5 w-3.5" aria-hidden="true" />
                        )}
                        <span>標記為行前待辦</span>
                      </Button>

                      <Select
                        disabled={isSubmitting || !isOnline}
                        value={assigneeUserId}
                        onValueChange={setAssigneeUserId}
                      >
                        <SelectTrigger
                          data-testid="packing-assignee-select"
                          aria-label="指派負責人"
                          className="min-h-[44px] w-40 text-xs"
                        >
                          <SelectValue placeholder="未指派負責人" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value={NO_ASSIGNEE}>未指派負責人</SelectItem>
                          {overview.members.map((member) => (
                            <SelectItem key={member.userId} value={member.userId}>
                              負責：{member.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>

                      <div className="flex items-center gap-1.5">
                        <Label
                          htmlFor="packing-due-date-input"
                          className="font-mono text-[11px] text-muted-foreground"
                        >
                          截止
                        </Label>
                        <Input
                          id="packing-due-date-input"
                          data-testid="packing-due-date-input"
                          type="date"
                          disabled={isSubmitting || !isOnline}
                          value={dueDate}
                          onChange={(e) => setDueDate(e.target.value)}
                          className="min-h-[44px] w-auto bg-surface font-mono text-xs"
                        />
                      </div>
                    </div>
                  ) : (
                    <p className="text-[11px] text-muted-foreground">
                      私人裝備僅您本人可見與勾選，團隊其他成員無法存取。
                    </p>
                  )}

                  <Button
                    type="submit"
                    size="sm"
                    disabled={isSubmitting || !isOnline}
                    className="h-8 gap-1.5 px-3 text-xs"
                  >
                    {isSubmitting ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                    ) : (
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    )}
                    <span>
                      {activeScope === "personal" ? "加入個人裝備" : "加入團隊項目"}
                    </span>
                  </Button>
                </div>
              </form>
            ) : (
              <p className="rounded-sm border border-border bg-card px-3 py-2 text-xs text-muted-foreground">
                檢視者可切換至「個人裝備」管理自己的裝備，或打勾自己被指派的團隊待辦。
              </p>
            )}
          </div>
        </Card>

        {/* Packing Items List */}
        {filteredItems.length === 0 ? (
          <Card className="border-dashed border-border bg-card p-8 text-center">
            <Luggage
              className="mx-auto mb-2 h-6 w-6 text-muted-foreground"
              aria-hidden="true"
            />
            <p className="text-sm font-medium text-foreground">
              {scopeItems.length === 0
                ? activeScope === "personal"
                  ? "個人裝備清單目前為空"
                  : "團隊共用與行前待辦清單目前為空"
                : "此篩選條件目前沒有項目"}
            </p>
          </Card>
        ) : (
          <Card className="divide-y divide-dashed divide-border overflow-hidden border-border bg-surface">
            {filteredItems.map((item) => {
              const catMeta = PACKING_CATEGORY_META[item.category];
              const isBusy = busyItemId === item.id;
              const toggleAllowed = canToggleItem(item);
              const deleteAllowed = canDeleteItem(item);

              return (
                <div
                  key={item.id}
                  id={`packing-${item.id}`}
                  data-testid={`packing-item-${item.id}`}
                  className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
                >
                  <div className="flex min-w-0 flex-1 items-center gap-3">
                    <button
                      type="button"
                      disabled={isBusy || !toggleAllowed}
                      aria-label={`${item.isChecked ? "取消勾選" : "勾選"} ${item.title}`}
                      onClick={() => handleToggleItem(item)}
                      className={cn(
                        "inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-sm border transition-colors",
                        item.isChecked
                          ? "border-[color:var(--stamp-lodging)] bg-[color:var(--stamp-lodging)]/15 text-[color:var(--stamp-lodging)]"
                          : "border-border bg-card text-muted-foreground hover:border-foreground",
                        !toggleAllowed && "cursor-not-allowed opacity-50",
                      )}
                    >
                      {item.isChecked ? (
                        <CheckSquare className="h-4 w-4" aria-hidden="true" />
                      ) : (
                        <Square className="h-4 w-4" aria-hidden="true" />
                      )}
                    </button>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={cn(
                            "break-words text-sm font-medium",
                            item.isChecked
                              ? "text-muted-foreground line-through"
                              : "text-foreground",
                          )}
                        >
                          {item.title}
                        </span>
                        <span className="font-mono text-xs text-muted-foreground tabular-nums">
                          x{item.quantity}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                        <span
                          style={{
                            color: catMeta.cssVar,
                            borderColor: catMeta.cssVar,
                            backgroundColor: `color-mix(in srgb, ${catMeta.cssVar} 12%, transparent)`,
                          }}
                          className="rounded-sm border px-1.5 py-0.5 font-medium"
                        >
                          {catMeta.label}
                        </span>

                        {item.isTodo ? (
                          <span
                            style={{
                              color: "var(--stamp-food)",
                              borderColor: "var(--stamp-food)",
                            }}
                            className="rounded-sm border px-1.5 py-0.5 font-mono text-[10px]"
                          >
                            行前待辦
                          </span>
                        ) : null}

                        {item.assigneeName ? (
                          <span className="inline-flex items-center gap-1 rounded-sm border border-border bg-card px-1.5 py-0.5 font-mono text-[10px] text-foreground">
                            <span
                              aria-hidden="true"
                              className="inline-flex h-4 w-4 items-center justify-center rounded-sm bg-secondary text-[9px] font-bold"
                            >
                              {item.assigneeName.trim().slice(0, 1).toUpperCase()}
                            </span>
                            <span>負責：{item.assigneeName}</span>
                          </span>
                        ) : null}

                        {item.dueDate ? (() => {
                          const urgency = getDueDateUrgency(
                            item.dueDate,
                            item.isChecked,
                            todayIso,
                          );
                          return (
                            <span
                              style={
                                urgency === "overdue"
                                  ? {
                                      color: "var(--stamp-attraction)",
                                      borderColor:
                                        "color-mix(in srgb, var(--stamp-attraction) 45%, transparent)",
                                      backgroundColor:
                                        "color-mix(in srgb, var(--stamp-attraction) 12%, transparent)",
                                    }
                                  : urgency === "due_soon"
                                    ? {
                                        color: "var(--stamp-food)",
                                        borderColor:
                                          "color-mix(in srgb, var(--stamp-food) 45%, transparent)",
                                        backgroundColor:
                                          "color-mix(in srgb, var(--stamp-food) 12%, transparent)",
                                      }
                                    : undefined
                              }
                              className="inline-flex items-center gap-1 rounded-sm border border-border bg-card px-1.5 py-0.5 font-mono text-[10px] text-muted-foreground tabular-nums"
                            >
                              <CalendarClock className="h-3 w-3" aria-hidden="true" />
                              <span>
                                截止 {item.dueDate}
                                {urgency === "overdue"
                                  ? "（已逾期）"
                                  : urgency === "due_soon"
                                    ? "（即將到期）"
                                    : ""}
                              </span>
                            </span>
                          );
                        })() : null}

                        {canManageShared && item.scope === "shared" ? (
                          <Select
                            disabled={isBusy}
                            value={item.assigneeUserId ?? NO_ASSIGNEE}
                            onValueChange={(value) =>
                              void handleUpdateAssignment(
                                item,
                                value === NO_ASSIGNEE ? null : value,
                                item.dueDate,
                              )
                            }
                          >
                            <SelectTrigger
                              aria-label={`指派 ${item.title} 負責人`}
                              className="h-7 w-auto gap-1 bg-card px-2 font-mono text-[10px]"
                            >
                              <SelectValue placeholder="變更負責人" />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value={NO_ASSIGNEE}>未指派</SelectItem>
                              {overview.members.map((member) => (
                                <SelectItem
                                  key={member.userId}
                                  value={member.userId}
                                >
                                  {member.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  {deleteAllowed ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={isBusy}
                      aria-label={`刪除 ${item.title}`}
                      onClick={() => handleDeleteItem(item)}
                      className="h-8 w-8 shrink-0 text-destructive hover:text-destructive"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  ) : null}
                </div>
              );
            })}
          </Card>
        )}
      </div>

      {/* Copy Packing Template Modal */}
      <Dialog open={copyOpen} onOpenChange={setCopyOpen}>
        <DialogContent className="w-[calc(100vw-1.5rem)] max-w-md">
          <DialogHeader>
            <DialogTitle>從既有旅程複製打包結構</DialogTitle>
            <DialogDescription>
              僅會複製「您自己」在來源旅程的個人裝備，以及該旅程的團隊共用裝備／待辦，並重設勾選狀態與舊負責人；其他團員的私人清單絕不會外洩。
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="copy-source-trip">選擇來源旅程</Label>
              <Select
                disabled={isCopying}
                value={selectedSourceTripId}
                onValueChange={setSelectedSourceTripId}
              >
                <SelectTrigger id="copy-source-trip">
                  <SelectValue placeholder="請選擇旅程" />
                </SelectTrigger>
                <SelectContent>
                  {overview.copyableTrips.map((tripOption) => (
                    <SelectItem key={tripOption.id} value={tripOption.id}>
                      {tripOption.title}（{tripOption.destination}）
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isCopying}
              onClick={() => setCopyOpen(false)}
            >
              取消
            </Button>
            <Button
              type="button"
              disabled={isCopying || !selectedSourceTripId}
              onClick={handleCopyTemplate}
            >
              {isCopying ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : null}
              <span>匯入打包結構</span>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Save Current Packing List as Personal Template Modal */}
      <Dialog open={saveTemplateOpen} onOpenChange={setSaveTemplateOpen}>
        <DialogContent className="w-[calc(100vw-1.5rem)] max-w-md">
          <DialogHeader>
            <DialogTitle>另存為個人打包範本</DialogTitle>
            <DialogDescription>
              將目前旅程可見的打包項目儲存至您的「個人打包範本庫」，方便日後開新團重複匯入。
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleSaveAsTemplate} className="space-y-4">
            <div className="space-y-1.5">
              <Label htmlFor="save-tpl-name">範本名稱</Label>
              <Input
                id="save-tpl-name"
                data-testid="save-tpl-name-input"
                type="text"
                maxLength={100}
                required
                disabled={isSavingTemplate}
                value={templateName}
                onChange={(e) => setTemplateName(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="save-tpl-desc">備註（選填）</Label>
              <Input
                id="save-tpl-desc"
                type="text"
                maxLength={240}
                disabled={isSavingTemplate}
                value={templateDesc}
                onChange={(e) => setTemplateDesc(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="save-tpl-scope">收錄範圍</Label>
              <Select
                disabled={isSavingTemplate}
                value={saveIncludeScope}
                onValueChange={(val) =>
                  setSaveIncludeScope(
                    val as "all_visible" | "personal" | "shared",
                  )
                }
              >
                <SelectTrigger id="save-tpl-scope">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all_visible">
                    我的個人裝備 ＋ 團隊共用項目
                  </SelectItem>
                  <SelectItem value="personal">僅我的個人裝備</SelectItem>
                  <SelectItem value="shared">僅團隊共用項目</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={isSavingTemplate}
                onClick={() => setSaveTemplateOpen(false)}
              >
                取消
              </Button>
              <Button
                type="submit"
                data-testid="save-tpl-submit-btn"
                disabled={isSavingTemplate}
              >
                {isSavingTemplate ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : null}
                <span>另存為範本</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Import Personal Packing Template Modal */}
      <Dialog open={importTemplateOpen} onOpenChange={setImportTemplateOpen}>
        <DialogContent className="w-[calc(100vw-1.5rem)] max-w-md">
          <DialogHeader>
            <DialogTitle>從個人範本庫匯入</DialogTitle>
            <DialogDescription>
              選擇已建立的個人打包範本，一鍵批次加入此旅程。
            </DialogDescription>
          </DialogHeader>

          {packingTemplates.length === 0 ? (
            <div className="space-y-3 py-2 text-xs text-muted-foreground">
              <p>您目前尚未建立任何個人打包範本。</p>
              <Button asChild variant="outline" size="sm">
                <Link href="/trips/templates">前往管理打包範本庫</Link>
              </Button>
            </div>
          ) : (
            <form onSubmit={handleImportFromTemplate} className="space-y-4">
              <div className="space-y-1.5">
                <Label htmlFor="import-tpl-select">選擇範本</Label>
                <Select
                  disabled={isImportingTemplate}
                  value={selectedTemplateId}
                  onValueChange={setSelectedTemplateId}
                >
                  <SelectTrigger
                    id="import-tpl-select"
                    data-testid="import-tpl-select"
                  >
                    <SelectValue placeholder="請選擇打包範本" />
                  </SelectTrigger>
                  <SelectContent>
                    {packingTemplates.map((tpl) => (
                      <SelectItem key={tpl.id} value={tpl.id}>
                        {tpl.name}（{tpl.items.length} 項）
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="import-tpl-scope">匯入目標清單</Label>
                <Select
                  disabled={isImportingTemplate}
                  value={importTargetScope}
                  onValueChange={(val) =>
                    setImportTargetScope(val as PackingScope)
                  }
                >
                  <SelectTrigger id="import-tpl-scope">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="personal">
                      匯入至「個人裝備」（僅自己可見）
                    </SelectItem>
                    <SelectItem value="shared">
                      匯入至「團隊共用裝備」
                    </SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <DialogFooter>
                <Button
                  type="button"
                  variant="outline"
                  disabled={isImportingTemplate}
                  onClick={() => setImportTemplateOpen(false)}
                >
                  取消
                </Button>
                <Button
                  type="submit"
                  data-testid="import-tpl-submit-btn"
                  disabled={isImportingTemplate || !selectedTemplateId}
                >
                  {isImportingTemplate ? (
                    <Loader2
                      className="h-4 w-4 animate-spin"
                      aria-hidden="true"
                    />
                  ) : null}
                  <span>確認匯入</span>
                </Button>
              </DialogFooter>
            </form>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
