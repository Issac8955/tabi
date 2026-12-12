"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  ArrowUpRight,
  CheckCircle2,
  Lock,
  Pencil,
  Plus,
  Receipt,
  ShoppingBag,
  Store,
  Tag,
  Trash2,
  User,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import {
  deleteShoppingItemAction,
  updateShoppingItemAction,
} from "@/actions/shopping";
import { ConvertShoppingDialog } from "@/components/shopping/convert-shopping-dialog";
import { ShoppingItemDialog } from "@/components/shopping/shopping-item-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import type { ShoppingScope, ShoppingStatus } from "@/db/schema";
import { formatMinorAmount } from "@/lib/money";
import { computeShoppingCurrencySummaries } from "@/lib/shopping";
import { cn } from "@/lib/utils";
import type {
  ShoppingItemDetail,
  TripShoppingOverview,
} from "@/services/shopping";

interface TripShoppingWorkspaceProps {
  overview: TripShoppingOverview;
}

const STATUS_META: Record<
  ShoppingStatus,
  { label: string; cssVar: string }
> = {
  planned: { label: "待買", cssVar: "var(--stamp-attraction)" },
  purchased: { label: "已買", cssVar: "var(--stamp-lodging)" },
  skipped: { label: "略過", cssVar: "var(--stamp-other)" },
};

const ALL_RECIPIENTS = "__all__";

export function TripShoppingWorkspace({
  overview,
}: TripShoppingWorkspaceProps) {
  const router = useRouter();
  const isArchived = Boolean(overview.trip.archivedAt);
  const canEditShared =
    !isArchived && (overview.role === "owner" || overview.role === "editor");

  const [scopeTab, setScopeTab] = useState<ShoppingScope>("personal");
  const [statusFilter, setStatusFilter] = useState<"all" | ShoppingStatus>(
    "all",
  );
  const [taxFreeOnly, setTaxFreeOnly] = useState(false);
  const [recipientFilter, setRecipientFilter] = useState<string>(ALL_RECIPIENTS);

  const [itemDialogOpen, setItemDialogOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<ShoppingItemDetail | null>(
    null,
  );
  const [convertDialogOpen, setConvertDialogOpen] = useState(false);
  const [convertingItem, setConvertingItem] =
    useState<ShoppingItemDetail | null>(null);
  const [busyItemId, setBusyItemId] = useState<string | null>(null);

  const personalItems = useMemo(
    () => overview.items.filter((i) => i.scope === "personal"),
    [overview.items],
  );
  const sharedItems = useMemo(
    () => overview.items.filter((i) => i.scope === "shared"),
    [overview.items],
  );

  const scopedItems = scopeTab === "personal" ? personalItems : sharedItems;

  const recipientOptions = useMemo(() => {
    const names = new Set<string>();
    for (const item of scopedItems) {
      if (item.recipientName?.trim()) {
        names.add(item.recipientName.trim());
      }
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b));
  }, [scopedItems]);

  const filteredItems = useMemo(() => {
    return scopedItems.filter((item) => {
      if (statusFilter !== "all" && item.status !== statusFilter) return false;
      if (taxFreeOnly && !item.taxFreeEligible) return false;
      if (
        recipientFilter !== ALL_RECIPIENTS &&
        (item.recipientName?.trim() ?? "") !== recipientFilter
      ) {
        return false;
      }
      return true;
    });
  }, [scopedItems, statusFilter, taxFreeOnly, recipientFilter]);

  const currencySummaries = useMemo(
    () => computeShoppingCurrencySummaries(scopedItems),
    [scopedItems],
  );

  function openCreateDialog() {
    setEditingItem(null);
    setItemDialogOpen(true);
  }

  function openEditDialog(item: ShoppingItemDetail) {
    setEditingItem(item);
    setItemDialogOpen(true);
  }

  function openConvertDialog(item: ShoppingItemDetail) {
    setConvertingItem(item);
    setConvertDialogOpen(true);
  }

  async function handleStatusChange(
    item: ShoppingItemDetail,
    nextStatus: ShoppingStatus,
  ) {
    if (item.status === nextStatus) return;
    setBusyItemId(item.id);
    try {
      const res = await updateShoppingItemAction(overview.trip.id, item.id, {
        status: nextStatus,
      });
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success(`已標記為「${STATUS_META[nextStatus].label}」`);
      router.refresh();
    } catch {
      toast.error("更新購物狀態時發生異常，請稍後再試。");
    } finally {
      setBusyItemId(null);
    }
  }

  async function handleDelete(item: ShoppingItemDetail) {
    setBusyItemId(item.id);
    try {
      const res = await deleteShoppingItemAction(overview.trip.id, item.id);
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success(`已刪除「${item.title}」`);
      router.refresh();
    } catch {
      toast.error("刪除購物項目時發生異常，請稍後再試。");
    } finally {
      setBusyItemId(null);
    }
  }

  const canMutateScope =
    !isArchived && (scopeTab === "personal" ? true : canEditShared);

  return (
    <>
      <div className="space-y-4">
        {/* Scope Switcher + Create Action */}
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="inline-flex flex-wrap rounded-md border border-border bg-card p-1">
            <Button
              type="button"
              size="sm"
              data-testid="shopping-scope-personal"
              variant={scopeTab === "personal" ? "default" : "ghost"}
              onClick={() => {
                setScopeTab("personal");
                setRecipientFilter(ALL_RECIPIENTS);
              }}
              className="h-8 gap-1.5 px-3 text-xs"
            >
              <Lock className="h-3.5 w-3.5" aria-hidden="true" />
              <span>個人購物／代購（{personalItems.length}）</span>
            </Button>

            <Button
              type="button"
              size="sm"
              data-testid="shopping-scope-shared"
              variant={scopeTab === "shared" ? "default" : "ghost"}
              onClick={() => {
                setScopeTab("shared");
                setRecipientFilter(ALL_RECIPIENTS);
              }}
              className="h-8 gap-1.5 px-3 text-xs"
            >
              <Users className="h-3.5 w-3.5" aria-hidden="true" />
              <span>團隊共用採購（{sharedItems.length}）</span>
            </Button>
          </div>

          {canMutateScope ? (
            <Button
              type="button"
              size="sm"
              data-testid="add-shopping-item-btn"
              onClick={openCreateDialog}
              className="self-start sm:self-center"
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
              <span>新增購物項目</span>
            </Button>
          ) : null}
        </div>

        {/* Budget vs Actual Summary Cards */}
        {currencySummaries.length > 0 ? (
          <div
            data-testid="shopping-summary-bar"
            className="grid grid-cols-1 gap-3 sm:grid-cols-2"
          >
            {currencySummaries.map((summary) => (
              <Card
                key={summary.currency}
                className="flex items-center justify-between gap-3 border-border bg-card px-4 py-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-2 font-mono text-xs font-semibold text-foreground">
                    <span>{summary.currency} 採購概覽</span>
                    <span className="text-[11px] font-normal text-muted-foreground tabular-nums">
                      ({summary.purchasedCount}/{summary.itemCount} 已買 ·{" "}
                      {summary.taxFreeCount} 可退稅)
                    </span>
                  </div>
                  <p className="font-mono text-[11px] text-muted-foreground tabular-nums">
                    預算總計：
                    {formatMinorAmount(
                      summary.budgetTotalMinor,
                      summary.currency,
                    )}
                  </p>
                </div>

                <div className="shrink-0 text-right font-mono tabular-nums">
                  <p className="text-[10px] tracking-wider text-muted-foreground uppercase">
                    ACTUAL
                  </p>
                  <p className="text-sm font-bold text-foreground">
                    {formatMinorAmount(
                      summary.actualTotalMinor,
                      summary.currency,
                    )}
                  </p>
                </div>
              </Card>
            ))}
          </div>
        ) : null}

        {/* Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(["all", "planned", "purchased", "skipped"] as const).map(
              (st) => {
                const count =
                  st === "all"
                    ? scopedItems.length
                    : scopedItems.filter((i) => i.status === st).length;
                const label = st === "all" ? "全部" : STATUS_META[st].label;
                return (
                  <Button
                    key={st}
                    type="button"
                    size="sm"
                    variant={statusFilter === st ? "default" : "outline"}
                    onClick={() => setStatusFilter(st)}
                    className={cn(
                      "h-7 px-2.5 text-xs tabular-nums",
                      statusFilter !== st && "bg-surface",
                    )}
                  >
                    {label}（{count}）
                  </Button>
                );
              },
            )}

            <Button
              type="button"
              size="sm"
              data-testid="shopping-filter-taxfree"
              variant={taxFreeOnly ? "default" : "outline"}
              onClick={() => setTaxFreeOnly((prev) => !prev)}
              className={cn(
                "h-7 gap-1 px-2.5 text-xs",
                !taxFreeOnly && "bg-surface",
              )}
            >
              <Tag className="h-3 w-3" aria-hidden="true" />
              <span>僅退稅</span>
            </Button>
          </div>

          {recipientOptions.length > 0 ? (
            <Select value={recipientFilter} onValueChange={setRecipientFilter}>
              <SelectTrigger className="h-7 w-40 bg-surface text-xs">
                <SelectValue placeholder="篩選代購對象" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL_RECIPIENTS}>所有代購對象</SelectItem>
                {recipientOptions.map((name) => (
                  <SelectItem key={name} value={name}>
                    代購：{name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          ) : null}
        </div>

        {/* Shopping Ticket Stub Cards */}
        {filteredItems.length === 0 ? (
          <Card className="border-dashed border-border bg-card p-8 text-center">
            <ShoppingBag
              className="mx-auto mb-2 h-6 w-6 text-muted-foreground"
              aria-hidden="true"
            />
            <p className="text-sm font-medium text-foreground">
              {scopedItems.length === 0
                ? scopeTab === "personal"
                  ? "尚未建立個人購物或代購清單"
                  : "尚未建立團隊共用採購項目"
                : "目前篩選條件下沒有符合的商品"}
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {scopeTab === "personal"
                ? "個人購物與代購紀錄僅你本人可見；購得後可一鍵轉入分帳。"
                : "可記錄旅伴共同採購的伴手禮、車用補給或團購商品。"}
            </p>
          </Card>
        ) : (
          <div className="space-y-3">
            {filteredItems.map((item) => {
              const statusMeta = STATUS_META[item.status];
              const isBusy = busyItemId === item.id;
              const isConverted = Boolean(
                item.linkedExpenseId && item.linkedExpenseExists,
              );
              const canEditThisItem =
                !isArchived &&
                (item.scope === "personal"
                  ? item.ownerUserId === overview.currentUserId
                  : canEditShared);

              return (
                <article
                  key={item.id}
                  id={`shopping-${item.id}`}
                  data-testid={`shopping-card-${item.id}`}
                  className="flex overflow-hidden rounded-md border border-border bg-surface"
                >
                  {/* Left Ticket Stub: Status & Quantity */}
                  <div className="flex w-[76px] shrink-0 flex-col justify-between bg-card px-2 py-3 text-center sm:w-24">
                    <div>
                      <span
                        style={{
                          borderColor: `color-mix(in srgb, ${statusMeta.cssVar} 45%, transparent)`,
                          backgroundColor: `color-mix(in srgb, ${statusMeta.cssVar} 14%, transparent)`,
                          color: statusMeta.cssVar,
                        }}
                        className="inline-block rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-semibold"
                      >
                        {statusMeta.label}
                      </span>
                    </div>

                    <div className="space-y-0.5 border-t border-dashed border-border pt-2">
                      <span className="block font-mono text-xs font-semibold text-foreground tabular-nums">
                        ×{item.quantity}
                      </span>
                      <span className="block font-mono text-[10px] text-muted-foreground">
                        {item.currency}
                      </span>
                    </div>
                  </div>

                  {/* Right Content */}
                  <div className="min-w-0 flex-1 space-y-2.5 border-l border-dashed border-border p-3.5 sm:p-4">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <h3 className="break-words text-sm font-semibold text-foreground sm:text-base">
                            {item.title}
                          </h3>

                          {item.taxFreeEligible ? (
                            <Badge
                              variant="outline"
                              style={{
                                borderColor:
                                  "color-mix(in srgb, var(--stamp-lodging) 50%, transparent)",
                                backgroundColor:
                                  "color-mix(in srgb, var(--stamp-lodging) 14%, transparent)",
                                color: "var(--stamp-lodging)",
                              }}
                              className="gap-1 font-mono text-[10px]"
                            >
                              <Tag className="h-2.5 w-2.5" aria-hidden="true" />
                              <span>Tax-Free</span>
                            </Badge>
                          ) : null}

                          {item.recipientName ? (
                            <Badge
                              variant="outline"
                              style={{
                                borderColor:
                                  "color-mix(in srgb, var(--stamp-attraction) 50%, transparent)",
                                backgroundColor:
                                  "color-mix(in srgb, var(--stamp-attraction) 14%, transparent)",
                                color: "var(--stamp-attraction)",
                              }}
                              className="gap-1 text-[10px]"
                            >
                              <User className="h-2.5 w-2.5" aria-hidden="true" />
                              <span>代購：{item.recipientName}</span>
                            </Badge>
                          ) : null}

                          {item.targetStore ? (
                            <Badge
                              variant="outline"
                              style={{
                                borderColor:
                                  "color-mix(in srgb, var(--stamp-shopping) 50%, transparent)",
                                backgroundColor:
                                  "color-mix(in srgb, var(--stamp-shopping) 14%, transparent)",
                                color: "var(--stamp-shopping)",
                              }}
                              className="gap-1 text-[10px]"
                            >
                              <Store className="h-2.5 w-2.5" aria-hidden="true" />
                              <span>{item.targetStore}</span>
                            </Badge>
                          ) : null}
                        </div>
                      </div>

                      {/* Budget vs Actual Price */}
                      <div className="shrink-0 text-right font-mono tabular-nums">
                        {item.actualMinor !== null ? (
                          <p className="text-sm font-bold text-foreground sm:text-base">
                            {formatMinorAmount(item.actualMinor, item.currency)}
                          </p>
                        ) : item.budgetMinor !== null ? (
                          <p className="text-sm font-semibold text-muted-foreground sm:text-base">
                            預算{" "}
                            {formatMinorAmount(item.budgetMinor, item.currency)}
                          </p>
                        ) : (
                          <p className="text-xs text-muted-foreground">未填金額</p>
                        )}
                        {item.actualMinor !== null &&
                        item.budgetMinor !== null ? (
                          <p className="text-[11px] text-muted-foreground">
                            預算{" "}
                            {formatMinorAmount(item.budgetMinor, item.currency)}
                          </p>
                        ) : null}
                      </div>
                    </div>

                    {item.note ? (
                      <p className="break-words rounded-sm border border-border/70 bg-card px-2.5 py-1.5 text-xs text-muted-foreground">
                        {item.note}
                      </p>
                    ) : null}

                    {/* Actions Row */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                      <div className="flex flex-wrap items-center gap-1">
                        {canEditThisItem ? (
                          <>
                            {(["planned", "purchased", "skipped"] as const).map(
                              (st) => (
                                <Button
                                  key={st}
                                  type="button"
                                  size="sm"
                                  variant={
                                    item.status === st ? "secondary" : "ghost"
                                  }
                                  disabled={isBusy}
                                  onClick={() => handleStatusChange(item, st)}
                                  className="h-7 px-2 text-[11px]"
                                >
                                  {STATUS_META[st].label}
                                </Button>
                              ),
                            )}
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={isBusy}
                              onClick={() => openEditDialog(item)}
                              className="h-7 px-2 text-xs text-muted-foreground"
                            >
                              <Pencil className="h-3 w-3" aria-hidden="true" />
                              <span>編輯</span>
                            </Button>
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              disabled={isBusy}
                              onClick={() => handleDelete(item)}
                              className="h-7 px-2 text-xs text-destructive hover:text-destructive"
                            >
                              <Trash2 className="h-3 w-3" aria-hidden="true" />
                              <span>刪除</span>
                            </Button>
                          </>
                        ) : null}
                      </div>

                      <div className="flex shrink-0 items-center gap-2">
                        {isConverted ? (
                          <Link
                            href={`/trips/${overview.trip.id}/expenses#expense-${item.linkedExpenseId}`}
                            data-testid={`shopping-linked-expense-${item.id}`}
                            style={{
                              borderColor:
                                "color-mix(in srgb, var(--stamp-flight) 50%, transparent)",
                              backgroundColor:
                                "color-mix(in srgb, var(--stamp-flight) 14%, transparent)",
                              color: "var(--stamp-flight)",
                            }}
                            className="inline-flex h-7 items-center gap-1 rounded-sm border px-2.5 font-mono text-xs font-semibold hover:opacity-90"
                          >
                            <CheckCircle2
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
                            <span>已入帳</span>
                            <ArrowUpRight
                              className="h-3 w-3"
                              aria-hidden="true"
                            />
                          </Link>
                        ) : canEditThisItem ? (
                          <Button
                            type="button"
                            size="sm"
                            variant="outline"
                            data-testid={`shopping-convert-btn-${item.id}`}
                            disabled={isBusy}
                            onClick={() => openConvertDialog(item)}
                            className="h-7 gap-1 bg-card px-2.5 text-xs font-medium"
                          >
                            <Receipt className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>轉入分帳</span>
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </div>

      <ShoppingItemDialog
        open={itemDialogOpen}
        onOpenChange={setItemDialogOpen}
        tripId={overview.trip.id}
        role={overview.role}
        defaultScope={scopeTab}
        defaultCurrency={overview.defaultCurrency}
        editingItem={editingItem}
        onSaved={() => router.refresh()}
      />

      <ConvertShoppingDialog
        open={convertDialogOpen}
        onOpenChange={setConvertDialogOpen}
        tripId={overview.trip.id}
        currentUserId={overview.currentUserId}
        members={overview.members}
        item={convertingItem}
        onConverted={() => router.refresh()}
      />
    </>
  );
}
