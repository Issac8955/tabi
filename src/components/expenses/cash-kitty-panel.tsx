"use client";

import { useState, type FormEvent } from "react";
import {
  AlertTriangle,
  Banknote,
  ChevronDown,
  ChevronUp,
  Loader2,
  Plus,
  PlusCircle,
  Trash2,
  Wallet,
} from "lucide-react";
import { toast } from "sonner";
import {
  createCashKittyAction,
  createCashKittyContributionAction,
  deleteCashKittyAction,
  deleteCashKittyContributionAction,
} from "@/actions/expenses";
import { Badge } from "@/components/ui/badge";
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
import { COMMON_CURRENCIES } from "@/lib/constants";
import {
  formatMinorAmount,
  getCurrencyExponent,
  parseMajorAmountToMinor,
} from "@/lib/money";
import { cn } from "@/lib/utils";
import type { CashKittyDetail } from "@/services/cash-kitties";
import type { ExpenseParticipantOption } from "@/services/expenses";

interface CashKittyPanelProps {
  tripId: string;
  baseCurrency: string;
  currentUserId: string;
  members: ExpenseParticipantOption[];
  kitties: CashKittyDetail[];
  canEdit: boolean;
  onUpdated: () => void;
  onSpendFromKitty: (kitty: CashKittyDetail) => void;
}

export function CashKittyPanel({
  tripId,
  baseCurrency,
  currentUserId,
  members,
  kitties,
  canEdit,
  onUpdated,
  onSpendFromKitty,
}: CashKittyPanelProps) {
  const [createOpen, setCreateOpen] = useState(false);
  const [kittyName, setKittyName] = useState("");
  const [kittyCurrency, setKittyCurrency] = useState(
    baseCurrency === "JPY" ? "JPY" : "JPY",
  );
  const [custodianUserId, setCustodianUserId] = useState(
    members.some((m) => m.userId === currentUserId)
      ? currentUserId
      : (members[0]?.userId ?? currentUserId),
  );
  const [isCreating, setIsCreating] = useState(false);

  const [contribKitty, setContribKitty] = useState<CashKittyDetail | null>(null);
  const [contributorUserId, setContributorUserId] = useState(currentUserId);
  const [contribAmount, setContribAmount] = useState("");
  const [contribNote, setContribNote] = useState("");
  const [isContributing, setIsContributing] = useState(false);

  const [expandedKittyIds, setExpandedKittyIds] = useState<Record<string, boolean>>(
    {},
  );
  const [busyId, setBusyId] = useState<string | null>(null);

  const currencyOptions = COMMON_CURRENCIES.some((c) => c.value === baseCurrency)
    ? COMMON_CURRENCIES
    : [{ value: baseCurrency, label: baseCurrency }, ...COMMON_CURRENCIES];

  async function handleCreateKitty(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const trimmedName = kittyName.trim();
    if (!trimmedName) {
      toast.error("請輸入公數現金袋名稱");
      return;
    }

    setIsCreating(true);
    try {
      const result = await createCashKittyAction(tripId, {
        name: trimmedName,
        currency: kittyCurrency,
        custodianUserId,
      });
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      toast.success(`已建立公數現金袋「${result.data.kitty.name}」`);
      setKittyName("");
      setCreateOpen(false);
      onUpdated();
    } catch {
      toast.error("建立公數現金袋失敗，請稍後再試");
    } finally {
      setIsCreating(false);
    }
  }

  async function handleContribute(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!contribKitty) return;

    const amountMinor = parseMajorAmountToMinor(
      contribAmount,
      contribKitty.currency,
    );
    if (amountMinor === null) {
      toast.error("請輸入有效的正數注資金額");
      return;
    }

    setIsContributing(true);
    try {
      const result = await createCashKittyContributionAction(
        tripId,
        contribKitty.id,
        {
          contributorUserId,
          amountMinor,
          note: contribNote.trim() || null,
        },
      );
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      toast.success(
        `已登記注資 ${formatMinorAmount(amountMinor, contribKitty.currency)}`,
      );
      setContribAmount("");
      setContribNote("");
      setExpandedKittyIds((prev) => ({ ...prev, [contribKitty.id]: true }));
      setContribKitty(null);
      onUpdated();
    } catch {
      toast.error("登記公數注資失敗，請稍後再試");
    } finally {
      setIsContributing(false);
    }
  }

  async function handleDeleteKitty(kitty: CashKittyDetail) {
    setBusyId(kitty.id);
    try {
      const result = await deleteCashKittyAction(tripId, kitty.id);
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      toast.success(`已刪除公數現金袋「${kitty.name}」`);
      onUpdated();
    } catch {
      toast.error("刪除公數現金袋失敗");
    } finally {
      setBusyId(null);
    }
  }

  async function handleDeleteContribution(kittyId: string, contributionId: string) {
    setBusyId(contributionId);
    try {
      const result = await deleteCashKittyContributionAction(
        tripId,
        kittyId,
        contributionId,
      );
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      toast.success("已刪除該筆注資紀錄");
      onUpdated();
    } catch {
      toast.error("刪除注資紀錄失敗");
    } finally {
      setBusyId(null);
    }
  }

  return (
    <section
      data-testid="cash-kitty-panel"
      aria-label="公數現金袋"
      className="space-y-3"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 font-mono text-xs font-semibold tracking-wider text-foreground uppercase">
            <Banknote className="h-4 w-4" aria-hidden="true" />
            <span>CASH KITTY · 公數現金袋</span>
          </h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            團友先存入現金交由保管人統一付款，旅尾餘款退還或透支補差會自動併入動態結算。
          </p>
        </div>

        {canEdit ? (
          <Button
            type="button"
            size="sm"
            variant="outline"
            data-testid="kitty-create-btn"
            onClick={() => {
              setCustodianUserId(
                members.some((m) => m.userId === currentUserId)
                  ? currentUserId
                  : (members[0]?.userId ?? currentUserId),
              );
              setCreateOpen(true);
            }}
            className="min-h-[44px] bg-card px-3 text-xs"
          >
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>建立公數袋</span>
          </Button>
        ) : null}
      </div>

      {kitties.length === 0 ? (
        <Card className="border-dashed border-border bg-card p-5 text-center text-xs text-muted-foreground">
          尚未建立公數現金袋。若團隊有共用現金池（例如日圓公費信封），可點擊「建立公數袋」追蹤餘額。
        </Card>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {kitties.map((kitty) => {
            const expanded = Boolean(expandedKittyIds[kitty.id]);
            const canDeleteEmpty =
              canEdit &&
              kitty.contributions.length === 0 &&
              kitty.expenseCount === 0;

            return (
              <Card
                key={kitty.id}
                data-testid={`cash-kitty-card-${kitty.id}`}
                className="min-w-0 overflow-hidden border-border bg-card"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-dashed border-border bg-secondary/45 px-4 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge
                        variant="outline"
                        className="bg-surface font-mono text-[10px] font-bold"
                      >
                        {kitty.currency}
                      </Badge>
                      <h3 className="truncate text-sm font-semibold text-foreground">
                        {kitty.name}
                      </h3>
                      {kitty.isOverdrawn ? (
                        <span
                          data-testid={`kitty-overdraft-badge-${kitty.id}`}
                          style={{
                            color: "var(--stamp-food)",
                            borderColor:
                              "color-mix(in srgb, var(--stamp-food) 50%, transparent)",
                            backgroundColor:
                              "color-mix(in srgb, var(--stamp-food) 14%, transparent)",
                          }}
                          className="inline-flex items-center gap-1 rounded-sm border px-1.5 py-0.5 font-mono text-[10px] font-semibold"
                        >
                          <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                          <span>透支代墊</span>
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-0.5 font-mono text-[11px] text-muted-foreground">
                      保管人：{kitty.custodianName}
                    </p>
                  </div>

                  {canDeleteEmpty ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      disabled={busyId === kitty.id}
                      aria-label={`刪除公數袋 ${kitty.name}`}
                      data-testid={`kitty-delete-btn-${kitty.id}`}
                      onClick={() => handleDeleteKitty(kitty)}
                      className="h-11 w-11 shrink-0 text-destructive hover:text-destructive"
                    >
                      <Trash2 className="h-4 w-4" aria-hidden="true" />
                    </Button>
                  ) : null}
                </div>

                <div className="space-y-3 bg-surface p-4">
                  <div className="grid grid-cols-3 gap-2 font-mono text-xs tabular-nums">
                    <div className="min-w-0 rounded-sm border border-border bg-card px-2.5 py-2">
                      <p className="text-[10px] text-muted-foreground">總注資</p>
                      <p
                        data-testid={`kitty-contributed-${kitty.id}`}
                        className="mt-0.5 truncate font-semibold text-foreground"
                      >
                        {formatMinorAmount(
                          kitty.totalContributedMinor,
                          kitty.currency,
                        )}
                      </p>
                    </div>

                    <div className="min-w-0 rounded-sm border border-border bg-card px-2.5 py-2">
                      <p className="text-[10px] text-muted-foreground">總已用</p>
                      <p
                        data-testid={`kitty-spent-${kitty.id}`}
                        className="mt-0.5 truncate font-semibold text-foreground"
                      >
                        {formatMinorAmount(kitty.totalSpentMinor, kitty.currency)}
                      </p>
                    </div>

                    <div className="min-w-0 rounded-sm border border-border bg-card px-2.5 py-2">
                      <p className="text-[10px] text-muted-foreground">即時餘額</p>
                      <p
                        data-testid={`kitty-balance-${kitty.id}`}
                        className={cn(
                          "mt-0.5 truncate font-bold",
                          kitty.isOverdrawn
                            ? "text-[color:var(--stamp-food)]"
                            : "text-[color:var(--stamp-lodging)]",
                        )}
                      >
                        {formatMinorAmount(kitty.balanceMinor, kitty.currency)}
                      </p>
                    </div>
                  </div>

                  {canEdit ? (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        data-testid={`kitty-contribute-btn-${kitty.id}`}
                        onClick={() => {
                          setContributorUserId(currentUserId);
                          setContribAmount("");
                          setContribNote("");
                          setContribKitty(kitty);
                        }}
                        className="min-h-[44px] bg-card px-3 text-xs"
                      >
                        <PlusCircle className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>團友注資</span>
                      </Button>

                      <Button
                        type="button"
                        size="sm"
                        data-testid={`kitty-spend-btn-${kitty.id}`}
                        onClick={() => onSpendFromKitty(kitty)}
                        className="min-h-[44px] px-3 text-xs"
                      >
                        <Wallet className="h-3.5 w-3.5" aria-hidden="true" />
                        <span>用公數記帳</span>
                      </Button>
                    </div>
                  ) : null}

                  <div className="border-t border-dashed border-border pt-2">
                    <button
                      type="button"
                      onClick={() =>
                        setExpandedKittyIds((prev) => ({
                          ...prev,
                          [kitty.id]: !expanded,
                        }))
                      }
                      className="flex min-h-[36px] w-full items-center justify-between text-left font-mono text-[11px] text-muted-foreground hover:text-foreground"
                    >
                      <span>
                        注資流水（{kitty.contributions.length}）· 公數支出（
                        {kitty.expenseCount}）
                      </span>
                      {expanded ? (
                        <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                      ) : (
                        <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                      )}
                    </button>

                    {expanded ? (
                      kitty.contributions.length === 0 ? (
                        <p className="mt-1.5 text-xs text-muted-foreground">
                          尚未有團友注資紀錄。
                        </p>
                      ) : (
                        <ul className="mt-2 space-y-1.5">
                          {kitty.contributions.map((c) => (
                            <li
                              key={c.id}
                              className="flex items-center justify-between gap-2 rounded-sm border border-border bg-card px-2.5 py-1.5 text-xs"
                            >
                              <div className="min-w-0">
                                <p className="truncate font-medium text-foreground">
                                  {c.contributorName}
                                  {c.note ? ` · ${c.note}` : ""}
                                </p>
                              </div>
                              <div className="flex shrink-0 items-center gap-1.5">
                                <span className="font-mono font-semibold text-foreground tabular-nums">
                                  +{formatMinorAmount(c.amountMinor, kitty.currency)}
                                </span>
                                {canEdit ? (
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    disabled={busyId === c.id}
                                    aria-label={`刪除注資紀錄 ${c.contributorName}`}
                                    onClick={() =>
                                      handleDeleteContribution(kitty.id, c.id)
                                    }
                                    className="h-8 w-8 text-destructive hover:text-destructive"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                                  </Button>
                                ) : null}
                              </div>
                            </li>
                          ))}
                        </ul>
                      )
                    ) : null}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Create Kitty Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="w-[calc(100vw-1rem)] max-w-md">
          <DialogHeader>
            <DialogTitle>建立公數現金袋</DialogTitle>
            <DialogDescription>
              建立後幣種即鎖定（確保流水帳清晰一致），指定一位團友擔任現金保管人。
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleCreateKitty} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="kitty-name-input">現金袋名稱</Label>
              <Input
                id="kitty-name-input"
                data-testid="kitty-name-input"
                type="text"
                maxLength={100}
                required
                placeholder="例如：北海道日圓公數袋"
                disabled={isCreating}
                value={kittyName}
                onChange={(e) => setKittyName(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div className="space-y-1.5">
                <Label htmlFor="kitty-currency-select">幣種</Label>
                <Select
                  disabled={isCreating}
                  value={kittyCurrency}
                  onValueChange={setKittyCurrency}
                >
                  <SelectTrigger id="kitty-currency-select" data-testid="kitty-currency-select">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {currencyOptions.map((c) => (
                      <SelectItem key={c.value} value={c.value}>
                        {c.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="kitty-custodian-select">現金保管人</Label>
                <Select
                  disabled={isCreating}
                  value={custodianUserId}
                  onValueChange={setCustodianUserId}
                >
                  <SelectTrigger id="kitty-custodian-select" data-testid="kitty-custodian-select">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {members.map((m) => (
                      <SelectItem key={m.userId} value={m.userId}>
                        {m.userName}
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
                disabled={isCreating}
                onClick={() => setCreateOpen(false)}
                className="min-h-[44px]"
              >
                取消
              </Button>
              <Button
                type="submit"
                data-testid="kitty-create-submit"
                disabled={isCreating}
                className="min-h-[44px]"
              >
                {isCreating ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : null}
                <span>建立公數袋</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Contribution Dialog */}
      <Dialog
        open={Boolean(contribKitty)}
        onOpenChange={(open) => {
          if (!open) setContribKitty(null);
        }}
      >
        <DialogContent className="w-[calc(100vw-1rem)] max-w-md">
          <DialogHeader>
            <DialogTitle>
              團友注資 · {contribKitty?.name ?? ""}（{contribKitty?.currency ?? ""}）
            </DialogTitle>
            <DialogDescription>
              記錄成員交給保管人「{contribKitty?.custodianName ?? ""}」的公數現金。
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleContribute} className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="contrib-member-select">注資成員</Label>
              <Select
                disabled={isContributing}
                value={contributorUserId}
                onValueChange={setContributorUserId}
              >
                <SelectTrigger id="contrib-member-select" data-testid="kitty-contrib-member-select">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {members.map((m) => (
                    <SelectItem key={m.userId} value={m.userId}>
                      {m.userName}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="contrib-amount-input">
                注資金額（{contribKitty?.currency ?? ""}）
              </Label>
              <Input
                id="contrib-amount-input"
                data-testid="kitty-contrib-amount-input"
                type="text"
                inputMode="decimal"
                required
                placeholder={
                  contribKitty && getCurrencyExponent(contribKitty.currency) === 0
                    ? "10000"
                    : "500.00"
                }
                disabled={isContributing}
                className="font-mono tabular-nums"
                value={contribAmount}
                onChange={(e) => setContribAmount(e.target.value)}
              />
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="contrib-note-input">備註（可選）</Label>
              <Input
                id="contrib-note-input"
                type="text"
                maxLength={300}
                placeholder="例如：機場現金先合資"
                disabled={isContributing}
                value={contribNote}
                onChange={(e) => setContribNote(e.target.value)}
              />
            </div>

            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                disabled={isContributing}
                onClick={() => setContribKitty(null)}
                className="min-h-[44px]"
              >
                取消
              </Button>
              <Button
                type="submit"
                data-testid="kitty-contrib-submit"
                disabled={isContributing}
                className="min-h-[44px]"
              >
                {isContributing ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : null}
                <span>確認注資</span>
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </section>
  );
}
