"use client";

import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  Banknote,
  BookmarkPlus,
  Check,
  ChevronDown,
  ChevronUp,
  Coins,
  Loader2,
  Lock,
  Trash2,
  UserCheck,
  Users,
} from "lucide-react";
import { toast } from "sonner";
import {
  createExpenseAction,
  createSplitPresetAction,
  deleteSplitPresetAction,
  updateExpenseAction,
} from "@/actions/expenses";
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import type { ExpenseSplitMode } from "@/db/schema";
import {
  CATEGORY_META,
  COMMON_CURRENCIES,
  ITINERARY_CATEGORIES,
  type ItineraryCategory,
} from "@/lib/constants";
import { resolveEffectiveFxRate } from "@/lib/fx";
import {
  convertMinorByRate,
  formatMinorAmount,
  formatMinorNumeric,
  formatRateNumber,
  getCurrencyExponent,
  parseMajorAmountToMinor,
  parseNonNegativeMajorAmountToMinor,
} from "@/lib/money";
import { allocateExpenseSplitsMinor } from "@/lib/settlement";
import { cn } from "@/lib/utils";
import type { CashKittyDetail } from "@/services/cash-kitties";
import type {
  ExpenseDetail,
  ExpenseItineraryOption,
  ExpenseParticipantOption,
} from "@/services/expenses";
import type { SplitPresetDetail } from "@/services/split-presets";

export interface ExpensePrefillDraft {
  title?: string;
  currency?: string;
  amount?: string;
  exchangeRateOverride?: string;
  kittyId?: string | null;
}

interface ExpenseDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tripId: string;
  baseCurrency: string;
  defaultDate: string;
  currentUserId: string;
  members: ExpenseParticipantOption[];
  itineraryItems: ExpenseItineraryOption[];
  lockedFxRates: Record<string, number>;
  liveRatesToBase: Record<string, number> | null;
  cashKitties?: CashKittyDetail[];
  splitPresets?: SplitPresetDetail[];
  personalWeightedRates?: Record<string, number>;
  prefillDraft?: ExpensePrefillDraft | null;
  editingExpense?: ExpenseDetail | null;
  onSaved: () => void;
  onPresetsChanged?: () => void;
}

interface ExpenseFormState {
  title: string;
  category: ItineraryCategory;
  expenseDate: string;
  itineraryItemId: string;
  kittyId: string;
  isPersonal: boolean;
  currency: string;
  amount: string;
  showTaxField: boolean;
  taxOrService: string;
  exchangeRateOverride: string;
  saveAsLockedRate: boolean;
  payerMode: "single" | "multi";
  paidByUserId: string;
  multiPayers: Record<string, string>;
  splitMode: ExpenseSplitMode;
  equalUserIds: string[];
  ratioWeights: Record<string, string>;
  exactShares: Record<string, string>;
  notes: string;
}

const NO_ITINERARY_ITEM = "__none__";

function parsePositiveFloat(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const num = Number(trimmed);
  if (!Number.isFinite(num) || num <= 0) return null;
  return num;
}

function buildParticipantOptions(
  members: ExpenseParticipantOption[],
  editingExpense?: ExpenseDetail | null,
): Array<{ userId: string; userName: string }> {
  const seen = new Map<string, string>();
  for (const m of members) {
    seen.set(m.userId, m.userName);
  }
  if (editingExpense) {
    if (!seen.has(editingExpense.paidByUserId)) {
      seen.set(editingExpense.paidByUserId, editingExpense.paidByUserName);
    }
    for (const p of editingExpense.payers) {
      if (!seen.has(p.userId)) {
        seen.set(p.userId, p.userName);
      }
    }
    for (const split of editingExpense.splits) {
      if (!seen.has(split.userId)) {
        seen.set(split.userId, split.userName);
      }
    }
  }
  return Array.from(seen.entries()).map(([userId, userName]) => ({
    userId,
    userName,
  }));
}

function buildInitialState(params: {
  baseCurrency: string;
  defaultDate: string;
  currentUserId: string;
  members: ExpenseParticipantOption[];
  lockedFxRates: Record<string, number>;
  cashKitties?: CashKittyDetail[];
  prefillDraft?: ExpensePrefillDraft | null;
  editingExpense?: ExpenseDetail | null;
}): ExpenseFormState {
  const {
    baseCurrency,
    defaultDate,
    currentUserId,
    members,
    lockedFxRates,
    cashKitties = [],
    prefillDraft = null,
    editingExpense,
  } = params;

  const defaultRatioWeights: Record<string, string> = {};
  for (const m of members) {
    defaultRatioWeights[m.userId] = "1";
  }

  if (editingExpense) {
    const exactShares: Record<string, string> = {};
    const ratioWeights: Record<string, string> = { ...defaultRatioWeights };
    for (const split of editingExpense.splits) {
      exactShares[split.userId] = formatMinorNumeric(
        split.shareMinor,
        editingExpense.currency,
      );
      ratioWeights[split.userId] =
        split.splitWeight !== null && split.splitWeight > 0
          ? String(split.splitWeight)
          : "1";
    }
    for (const m of members) {
      if (!editingExpense.splits.some((s) => s.userId === m.userId)) {
        ratioWeights[m.userId] = "0";
      }
    }

    const multiPayers: Record<string, string> = {};
    for (const p of editingExpense.payers) {
      multiPayers[p.userId] = formatMinorNumeric(
        p.amountMinor,
        editingExpense.currency,
      );
    }

    const isMultiPayer = editingExpense.payers.length > 1;
    const hasOverride =
      editingExpense.exchangeRateOverride !== null &&
      editingExpense.exchangeRateOverride > 0;

    return {
      title: editingExpense.title,
      category: editingExpense.category,
      expenseDate: editingExpense.expenseDate,
      itineraryItemId: editingExpense.itineraryItemId ?? NO_ITINERARY_ITEM,
      kittyId: editingExpense.kittyId ?? "",
      isPersonal: editingExpense.isPersonal,
      currency: editingExpense.currency,
      amount: formatMinorNumeric(
        editingExpense.amountMinor,
        editingExpense.currency,
      ),
      showTaxField: editingExpense.taxOrServiceMinor > 0,
      taxOrService:
        editingExpense.taxOrServiceMinor > 0
          ? formatMinorNumeric(
              editingExpense.taxOrServiceMinor,
              editingExpense.currency,
            )
          : "",
      exchangeRateOverride:
        editingExpense.currency === baseCurrency
          ? ""
          : hasOverride
            ? formatRateNumber(editingExpense.exchangeRateOverride!)
            : "",
      saveAsLockedRate:
        editingExpense.currency !== baseCurrency &&
        lockedFxRates[editingExpense.currency] === undefined,
      payerMode: isMultiPayer ? "multi" : "single",
      paidByUserId:
        editingExpense.payers[0]?.userId ?? editingExpense.paidByUserId,
      multiPayers,
      splitMode: editingExpense.splitMode,
      equalUserIds: editingExpense.splits.map((s) => s.userId),
      ratioWeights,
      exactShares,
      notes: editingExpense.notes ?? "",
    };
  }

  const prefillKitty = prefillDraft?.kittyId
    ? cashKitties.find((k) => k.id === prefillDraft.kittyId)
    : undefined;
  const resolvedCurrency = prefillKitty
    ? prefillKitty.currency
    : (prefillDraft?.currency ?? baseCurrency);
  const resolvedOverride = prefillDraft?.exchangeRateOverride ?? "";

  return {
    title: prefillDraft?.title ?? "",
    category: "food",
    expenseDate: defaultDate,
    itineraryItemId: NO_ITINERARY_ITEM,
    kittyId: prefillKitty?.id ?? "",
    isPersonal: false,
    currency: resolvedCurrency,
    amount: prefillDraft?.amount ?? "",
    showTaxField: false,
    taxOrService: "",
    exchangeRateOverride: resolvedOverride,
    saveAsLockedRate: false,
    payerMode: "single",
    paidByUserId: members.some((m) => m.userId === currentUserId)
      ? currentUserId
      : (members[0]?.userId ?? currentUserId),
    multiPayers: {},
    splitMode: "equal",
    equalUserIds: members.map((m) => m.userId),
    ratioWeights: defaultRatioWeights,
    exactShares: {},
    notes: "",
  };
}

export function ExpenseDialog({
  open,
  onOpenChange,
  tripId,
  baseCurrency,
  defaultDate,
  currentUserId,
  members,
  itineraryItems,
  lockedFxRates,
  liveRatesToBase,
  cashKitties = [],
  splitPresets = [],
  personalWeightedRates = {},
  prefillDraft = null,
  editingExpense = null,
  onSaved,
  onPresetsChanged,
}: ExpenseDialogProps) {
  const [form, setForm] = useState<ExpenseFormState>(() =>
    buildInitialState({
      baseCurrency,
      defaultDate,
      currentUserId,
      members,
      lockedFxRates,
      cashKitties,
      prefillDraft,
      editingExpense,
    }),
  );
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [savePresetOpen, setSavePresetOpen] = useState(false);
  const [presetNameDraft, setPresetNameDraft] = useState("");
  const [isSavingPreset, setIsSavingPreset] = useState(false);

  const initializedForOpenRef = useRef(false);
  const lastEditingExpenseIdRef = useRef<string | null>(null);
  const lastPrefillDraftRef = useRef<ExpensePrefillDraft | null>(null);

  useEffect(() => {
    if (!open) {
      initializedForOpenRef.current = false;
      lastEditingExpenseIdRef.current = null;
      lastPrefillDraftRef.current = null;
      return;
    }

    const editingId = editingExpense?.id ?? null;
    const shouldReinitialize =
      !initializedForOpenRef.current ||
      lastEditingExpenseIdRef.current !== editingId ||
      lastPrefillDraftRef.current !== prefillDraft;

    if (!shouldReinitialize) {
      return;
    }

    initializedForOpenRef.current = true;
    lastEditingExpenseIdRef.current = editingId;
    lastPrefillDraftRef.current = prefillDraft;

    setErrorMessage(null);
    setSavePresetOpen(false);
    setPresetNameDraft("");
    setForm(
      buildInitialState({
        baseCurrency,
        defaultDate,
        currentUserId,
        members,
        lockedFxRates,
        cashKitties,
        prefillDraft,
        editingExpense,
      }),
    );
  }, [
    open,
    baseCurrency,
    defaultDate,
    currentUserId,
    members,
    lockedFxRates,
    cashKitties,
    prefillDraft,
    editingExpense,
  ]);

  const selectedKitty = useMemo(
    () =>
      form.kittyId
        ? cashKitties.find((k) => k.id === form.kittyId) ?? null
        : null,
    [cashKitties, form.kittyId],
  );

  const participants = useMemo(
    () => buildParticipantOptions(members, editingExpense),
    [members, editingExpense],
  );

  const currencyOptions = useMemo(() => {
    const seen = new Set<string>(COMMON_CURRENCIES.map((c) => c.value));
    const list: Array<{ value: string; label: string }> = [
      ...COMMON_CURRENCIES,
    ];
    if (!seen.has(baseCurrency)) {
      list.unshift({ value: baseCurrency, label: baseCurrency });
    }
    if (editingExpense && !seen.has(editingExpense.currency)) {
      list.push({
        value: editingExpense.currency,
        label: editingExpense.currency,
      });
    }
    return list;
  }, [baseCurrency, editingExpense]);

  const isForeignCurrency = form.currency !== baseCurrency;
  const parsedAmountMinor = parseMajorAmountToMinor(form.amount, form.currency);
  const parsedTaxMinor =
    form.taxOrService.trim().length === 0
      ? 0
      : parseNonNegativeMajorAmountToMinor(form.taxOrService, form.currency);

  const grandTotalMinor =
    parsedAmountMinor !== null && parsedTaxMinor !== null
      ? parsedAmountMinor + parsedTaxMinor
      : null;

  const parsedOverrideRate = isForeignCurrency
    ? parsePositiveFloat(form.exchangeRateOverride)
    : null;
  const hasInvalidOverrideText =
    isForeignCurrency &&
    form.exchangeRateOverride.trim().length > 0 &&
    parsedOverrideRate === null;

  const effectiveFx = resolveEffectiveFxRate({
    currency: form.currency,
    baseCurrency,
    expenseOverrideRate: parsedOverrideRate,
    tripLockedRates: lockedFxRates,
    liveRatesToBase,
  });

  const convertedBasePreview =
    grandTotalMinor !== null && effectiveFx.rate !== null
      ? convertMinorByRate(
          grandTotalMinor,
          form.currency,
          baseCurrency,
          effectiveFx.rate,
        )
      : null;

  const multiPayerSummary = useMemo(() => {
    if (form.isPersonal || form.payerMode !== "multi") {
      return null;
    }

    let sum = 0;
    let hasInvalid = false;
    const entries: Array<{ userId: string; userName: string; amountMinor: number }> = [];

    for (const p of participants) {
      const raw = (form.multiPayers[p.userId] ?? "").trim();
      if (!raw || Number(raw) === 0) continue;
      const minor = parseMajorAmountToMinor(raw, form.currency);
      if (minor === null) {
        hasInvalid = true;
      } else {
        sum += minor;
        entries.push({ userId: p.userId, userName: p.userName, amountMinor: minor });
      }
    }

    return {
      sumMinor: sum,
      entries,
      hasInvalid,
      diffMinor: grandTotalMinor !== null ? grandTotalMinor - sum : null,
    };
  }, [
    form.isPersonal,
    form.payerMode,
    form.multiPayers,
    form.currency,
    participants,
    grandTotalMinor,
  ]);

  const splitPreview = useMemo(() => {
    if (form.isPersonal || grandTotalMinor === null || parsedAmountMinor === null || parsedTaxMinor === null) {
      return null;
    }

    if (form.splitMode === "equal") {
      if (form.equalUserIds.length === 0) return null;
      const shares = allocateExpenseSplitsMinor({
        amountMinor: parsedAmountMinor,
        taxOrServiceMinor: parsedTaxMinor,
        splitMode: "equal",
        splits: form.equalUserIds.map((userId) => ({ userId })),
      });
      return form.equalUserIds.map((userId, idx) => ({
        userId,
        userName:
          participants.find((p) => p.userId === userId)?.userName ?? "成員",
        shareMinor: shares[idx] ?? 0,
      }));
    }

    if (form.splitMode === "ratio") {
      const active: Array<{ userId: string; userName: string; weight: number }> = [];
      for (const p of participants) {
        const raw = (form.ratioWeights[p.userId] ?? "").trim();
        if (!raw || raw === "0") continue;
        const w = parsePositiveFloat(raw);
        if (w === null) return null;
        active.push({ userId: p.userId, userName: p.userName, weight: w });
      }
      if (active.length === 0) return null;
      const shares = allocateExpenseSplitsMinor({
        amountMinor: parsedAmountMinor,
        taxOrServiceMinor: parsedTaxMinor,
        splitMode: "ratio",
        splits: active.map((a) => ({ userId: a.userId, weight: a.weight })),
      });
      return active.map((a, idx) => ({
        userId: a.userId,
        userName: a.userName,
        shareMinor: shares[idx] ?? 0,
      }));
    }

    return null;
  }, [
    form.isPersonal,
    form.splitMode,
    form.equalUserIds,
    form.ratioWeights,
    grandTotalMinor,
    parsedAmountMinor,
    parsedTaxMinor,
    participants,
  ]);

  const exactValidation = useMemo(() => {
    if (form.isPersonal || form.splitMode !== "exact") {
      return null;
    }

    const exponent = getCurrencyExponent(form.currency);
    let sum = 0;
    let hasInvalid = false;

    for (const p of participants) {
      const raw = (form.exactShares[p.userId] ?? "").trim();
      if (!raw || raw === "0" || raw === "0.0" || raw === "0.00") {
        continue;
      }
      const parsed = parseMajorAmountToMinor(raw, form.currency);
      if (parsed === null) {
        hasInvalid = true;
      } else {
        sum += parsed;
      }
    }

    return {
      exponent,
      sumMinor: sum,
      hasInvalid,
      diffMinor: grandTotalMinor !== null ? grandTotalMinor - sum : null,
    };
  }, [
    form.isPersonal,
    form.splitMode,
    form.currency,
    form.exactShares,
    participants,
    grandTotalMinor,
  ]);

  function handleSelectKitty(nextKittyId: string) {
    if (!nextKittyId || nextKittyId === "__regular__") {
      setForm((prev) => ({
        ...prev,
        kittyId: "",
      }));
      return;
    }
    const kitty = cashKitties.find((k) => k.id === nextKittyId);
    if (!kitty) return;
    setForm((prev) => ({
      ...prev,
      kittyId: kitty.id,
      isPersonal: false,
      currency: kitty.currency,
      exchangeRateOverride:
        kitty.currency === baseCurrency ? "" : prev.exchangeRateOverride,
      saveAsLockedRate: false,
    }));
  }

  function handleApplySplitPreset(preset: SplitPresetDetail) {
    const validWeights = preset.memberWeights.filter((mw) =>
      participants.some((p) => p.userId === mw.userId),
    );
    if (validWeights.length === 0) {
      toast.error("此分帳模板內已無有效旅程成員");
      return;
    }

    if (preset.splitMode === "ratio") {
      const nextRatios: Record<string, string> = {};
      for (const p of participants) {
        nextRatios[p.userId] = "0";
      }
      for (const mw of validWeights) {
        nextRatios[mw.userId] = String(mw.weight);
      }
      setForm((prev) => ({
        ...prev,
        splitMode: "ratio",
        ratioWeights: nextRatios,
      }));
    } else {
      setForm((prev) => ({
        ...prev,
        splitMode: "equal",
        equalUserIds: validWeights.map((mw) => mw.userId),
      }));
    }
    toast.success(`已套用分帳模板「${preset.name}」`);
  }

  async function handleSaveCurrentAsPreset() {
    const trimmed = presetNameDraft.trim();
    if (!trimmed) {
      toast.error("請輸入分帳模板名稱");
      return;
    }

    let memberWeights: Array<{ userId: string; weight: number }> = [];
    const targetMode: ExpenseSplitMode =
      form.splitMode === "ratio" ? "ratio" : "equal";

    if (targetMode === "ratio") {
      for (const p of participants) {
        const raw = (form.ratioWeights[p.userId] ?? "").trim();
        if (!raw || raw === "0") continue;
        const w = parsePositiveFloat(raw);
        if (w !== null) {
          memberWeights.push({ userId: p.userId, weight: w });
        }
      }
    } else {
      memberWeights = form.equalUserIds.map((userId) => ({ userId, weight: 1 }));
    }

    if (memberWeights.length === 0) {
      toast.error("請先選擇至少一位分攤成員再儲存模板");
      return;
    }

    setIsSavingPreset(true);
    try {
      const res = await createSplitPresetAction(tripId, {
        name: trimmed,
        splitMode: targetMode,
        memberWeights,
      });
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success(`已儲存分帳模板「${res.data.preset.name}」`);
      setPresetNameDraft("");
      setSavePresetOpen(false);
      onPresetsChanged?.();
    } catch {
      toast.error("儲存分帳模板失敗");
    } finally {
      setIsSavingPreset(false);
    }
  }

  async function handleDeletePreset(preset: SplitPresetDetail) {
    try {
      const res = await deleteSplitPresetAction(tripId, preset.id);
      if (!res.ok) {
        toast.error(res.message);
        return;
      }
      toast.success(`已刪除分帳模板「${preset.name}」`);
      onPresetsChanged?.();
    } catch {
      toast.error("刪除分帳模板失敗");
    }
  }

  function handleCurrencyChange(nextCurrency: string) {
    if (selectedKitty) {
      return;
    }
    const hasLocked = lockedFxRates[nextCurrency] !== undefined;
    setForm((prev) => ({
      ...prev,
      currency: nextCurrency,
      exchangeRateOverride: "",
      saveAsLockedRate: nextCurrency !== baseCurrency && !hasLocked,
    }));
  }

  function toggleEqualParticipant(userId: string) {
    setForm((prev) => {
      const exists = prev.equalUserIds.includes(userId);
      const next = exists
        ? prev.equalUserIds.filter((id) => id !== userId)
        : [...prev.equalUserIds, userId];
      return { ...prev, equalUserIds: next };
    });
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setErrorMessage(null);

    if (parsedAmountMinor === null) {
      const msg = "請輸入有效的正數金額";
      setErrorMessage(msg);
      toast.error(msg);
      return;
    }

    if (parsedTaxMinor === null) {
      const msg = "稅金／服務費格式無效";
      setErrorMessage(msg);
      toast.error(msg);
      return;
    }

    if (hasInvalidOverrideText) {
      const msg = `請輸入有效的 ${form.currency} 兌 ${baseCurrency} 正數匯率`;
      setErrorMessage(msg);
      toast.error(msg);
      return;
    }

    const totalMinor = parsedAmountMinor + parsedTaxMinor;

    let payersPayload: Array<{ userId: string; amountMinor: number }> | undefined;
    let paidByUserIdPayload = form.paidByUserId;

    if (selectedKitty) {
      paidByUserIdPayload = selectedKitty.custodianUserId;
    } else if (!form.isPersonal && form.payerMode === "multi") {
      if (
        !multiPayerSummary ||
        multiPayerSummary.hasInvalid ||
        multiPayerSummary.entries.length === 0 ||
        multiPayerSummary.sumMinor !== totalMinor
      ) {
        const msg = "多人墊付金額總和必須等於含稅總金額";
        setErrorMessage(msg);
        toast.error(msg);
        return;
      }
      payersPayload = multiPayerSummary.entries.map((e) => ({
        userId: e.userId,
        amountMinor: e.amountMinor,
      }));
      paidByUserIdPayload = payersPayload[0]!.userId;
    }

    let splitsPayload: Array<{
      userId: string;
      shareMinor?: number;
      weight?: number;
    }> = [];

    if (!form.isPersonal) {
      if (form.splitMode === "equal") {
        if (form.equalUserIds.length === 0) {
          const msg = "至少須選擇一位分攤成員";
          setErrorMessage(msg);
          toast.error(msg);
          return;
        }
        splitsPayload = form.equalUserIds.map((userId) => ({ userId }));
      } else if (form.splitMode === "ratio") {
        const ratioEntries: Array<{ userId: string; weight: number }> = [];
        for (const p of participants) {
          const raw = (form.ratioWeights[p.userId] ?? "").trim();
          if (!raw || raw === "0") continue;
          const weight = parsePositiveFloat(raw);
          if (weight === null) {
            const msg = `${p.userName} 的比例份數必須為大於 0 的數字`;
            setErrorMessage(msg);
            toast.error(msg);
            return;
          }
          ratioEntries.push({ userId: p.userId, weight });
        }
        if (ratioEntries.length === 0) {
          const msg = "請為至少一位參與者輸入比例份數";
          setErrorMessage(msg);
          toast.error(msg);
          return;
        }
        splitsPayload = ratioEntries;
      } else {
        const exactEntries: Array<{ userId: string; shareMinor: number }> = [];
        let sum = 0;

        for (const p of participants) {
          const raw = (form.exactShares[p.userId] ?? "").trim();
          if (!raw || Number(raw) === 0) continue;
          const minor = parseMajorAmountToMinor(raw, form.currency);
          if (minor === null) {
            const msg = `${p.userName} 的分攤金額格式無效`;
            setErrorMessage(msg);
            toast.error(msg);
            return;
          }
          exactEntries.push({ userId: p.userId, shareMinor: minor });
          sum += minor;
        }

        if (exactEntries.length === 0 || sum !== totalMinor) {
          const msg = "指定分攤金額總和必須等於含稅總金額";
          setErrorMessage(msg);
          toast.error(msg);
          return;
        }
        splitsPayload = exactEntries;
      }
    }

    setIsSubmitting(true);
    const payload = {
      title: form.title,
      category: form.category,
      expenseDate: form.expenseDate,
      itineraryItemId:
        form.itineraryItemId === NO_ITINERARY_ITEM ? null : form.itineraryItemId,
      kittyId: selectedKitty ? selectedKitty.id : null,
      isPersonal: selectedKitty ? false : form.isPersonal,
      paidByUserId: paidByUserIdPayload,
      ...(!selectedKitty && payersPayload ? { payers: payersPayload } : {}),
      currency: form.currency,
      amountMinor: parsedAmountMinor,
      taxOrServiceMinor: parsedTaxMinor,
      exchangeRateOverride:
        isForeignCurrency && parsedOverrideRate !== null
          ? parsedOverrideRate
          : null,
      saveExchangeRate:
        isForeignCurrency && parsedOverrideRate !== null
          ? form.saveAsLockedRate
          : false,
      splitMode: form.isPersonal ? ("equal" as const) : form.splitMode,
      splits: splitsPayload,
      notes: form.notes || null,
    };

    try {
      const result = editingExpense
        ? await updateExpenseAction(tripId, editingExpense.id, payload)
        : await createExpenseAction(tripId, payload);

      if (!result.ok) {
        setErrorMessage(result.message);
        toast.error(result.message);
        return;
      }

      toast.success(editingExpense ? "已更新支出紀錄" : "已新增支出紀錄");
      onOpenChange(false);
      onSaved();
    } catch {
      const msg = "儲存支出紀錄時發生異常，請稍後再試。";
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setIsSubmitting(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            {editingExpense ? "編輯支出紀錄" : "新增支出紀錄"}
          </DialogTitle>
          <DialogDescription>
            支援純個人私密記帳、含稅分攤、比例／指定金額、多人墊付與三層匯率解析。
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} className="space-y-4">
          {errorMessage ? (
            <div
              role="alert"
              className="rounded-sm border border-destructive/40 bg-destructive/5 px-3 py-2 text-xs text-destructive"
            >
              {errorMessage}
            </div>
          ) : null}

          {/* Cash Kitty Payment Source Selector */}
          {cashKitties.length > 0 ? (
            <div className="space-y-2 rounded-md border border-border bg-card p-3">
              <Label
                htmlFor="expense-kitty-select"
                className="flex items-center gap-1.5 text-xs font-semibold"
              >
                <Banknote className="h-3.5 w-3.5" aria-hidden="true" />
                <span>付款資金來源（一般墊付 / 公數現金袋）</span>
              </Label>
              <Select
                disabled={isSubmitting}
                value={form.kittyId || "__regular__"}
                onValueChange={handleSelectKitty}
              >
                <SelectTrigger
                  id="expense-kitty-select"
                  data-testid="expense-kitty-select"
                  className="bg-surface"
                >
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="__regular__">
                    一般墊付（團友自費墊支或純個人記帳）
                  </SelectItem>
                  {cashKitties.map((k) => (
                    <SelectItem key={k.id} value={k.id}>
                      公數袋：{k.name}（{k.currency} · 保管人 {k.custodianName}）
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              {selectedKitty ? (
                <p className="text-[11px] text-muted-foreground">
                  已鎖定消費幣種為{" "}
                  <strong className="font-mono text-foreground">
                    {selectedKitty.currency}
                  </strong>
                  ，並自保管人「{selectedKitty.custodianName}」所管公數現金袋扣數（不可設為純個人帳）。
                </p>
              ) : null}
            </div>
          ) : null}

          {/* Prominent Personal Expense Toggle (hidden when spending from Cash Kitty) */}
          {!selectedKitty ? (
            <div className="rounded-md border border-border bg-card p-3">
              <label
                htmlFor="expense-personal-toggle"
                className="flex cursor-pointer items-center justify-between gap-3"
              >
                <div className="min-w-0 space-y-0.5">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-foreground">
                    <Lock className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>純個人記帳（不計入團體分帳）</span>
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    僅你本人可見與統計，同團成員與匯出報表完全隔離。
                  </p>
                </div>
                <input
                  id="expense-personal-toggle"
                  data-testid="expense-personal-toggle"
                  type="checkbox"
                  checked={form.isPersonal}
                  disabled={isSubmitting}
                  onChange={(e) =>
                    setForm({ ...form, isPersonal: e.target.checked })
                  }
                  className="h-4 w-4 shrink-0 rounded border-border accent-foreground"
                />
              </label>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="expense-title">支出名稱</Label>
            <Input
              id="expense-title"
              type="text"
              placeholder="例如：築地海鮮丼／成田特快車票"
              maxLength={120}
              required
              disabled={isSubmitting}
              value={form.title}
              onChange={(e) => setForm({ ...form, title: e.target.value })}
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="expense-category">支出分類</Label>
              <Select
                disabled={isSubmitting}
                value={form.category}
                onValueChange={(value) =>
                  setForm({ ...form, category: value as ItineraryCategory })
                }
              >
                <SelectTrigger id="expense-category">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ITINERARY_CATEGORIES.map((category) => (
                    <SelectItem key={category} value={category}>
                      {CATEGORY_META[category].label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1.5">
              <Label htmlFor="expense-date">支出日期</Label>
              <Input
                id="expense-date"
                type="date"
                required
                disabled={isSubmitting}
                className="font-mono tabular-nums"
                value={form.expenseDate}
                onChange={(e) =>
                  setForm({ ...form, expenseDate: e.target.value })
                }
              />
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="expense-currency">
                消費幣種{selectedKitty ? "（公數袋鎖定）" : ""}
              </Label>
              <Select
                disabled={isSubmitting || Boolean(selectedKitty)}
                value={form.currency}
                onValueChange={handleCurrencyChange}
              >
                <SelectTrigger id="expense-currency">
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
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="expense-amount">
                  金額（{form.currency}）
                </Label>
                <button
                  type="button"
                  data-testid="expense-tax-toggle"
                  onClick={() =>
                    setForm((prev) => ({
                      ...prev,
                      showTaxField: !prev.showTaxField,
                      taxOrService: prev.showTaxField ? "" : prev.taxOrService,
                    }))
                  }
                  className="inline-flex items-center gap-0.5 font-mono text-[11px] text-muted-foreground hover:text-foreground"
                >
                  {form.showTaxField ? (
                    <ChevronUp className="h-3 w-3" aria-hidden="true" />
                  ) : (
                    <ChevronDown className="h-3 w-3" aria-hidden="true" />
                  )}
                  <span>稅金／服務費</span>
                </button>
              </div>
              <Input
                id="expense-amount"
                type="text"
                inputMode="decimal"
                placeholder={
                  getCurrencyExponent(form.currency) === 0 ? "4500" : "128.50"
                }
                required
                disabled={isSubmitting}
                className="font-mono tabular-nums"
                value={form.amount}
                onChange={(e) => setForm({ ...form, amount: e.target.value })}
              />
            </div>
          </div>

          {form.showTaxField ? (
            <div className="grid grid-cols-1 gap-2 rounded-md border border-border bg-card p-3 sm:grid-cols-2 sm:items-center">
              <div className="space-y-1">
                <Label htmlFor="expense-tax-minor" className="text-xs">
                  稅金／服務費（{form.currency}）
                </Label>
                <Input
                  id="expense-tax-minor"
                  type="text"
                  inputMode="decimal"
                  placeholder="0"
                  disabled={isSubmitting}
                  className="h-8 bg-surface font-mono text-xs tabular-nums"
                  value={form.taxOrService}
                  onChange={(e) =>
                    setForm({ ...form, taxOrService: e.target.value })
                  }
                />
              </div>
              <div className="font-mono text-xs text-muted-foreground tabular-nums sm:text-right">
                {grandTotalMinor !== null ? (
                  <>
                    含稅總計：
                    <strong className="ml-1 text-foreground">
                      {formatMinorAmount(grandTotalMinor, form.currency)}
                    </strong>
                  </>
                ) : (
                  "將依分攤比例自動計入各人份額"
                )}
              </div>
            </div>
          ) : null}

          {/* 3-tier FX section */}
          {isForeignCurrency ? (
            <div className="space-y-2 rounded-md border border-border bg-card p-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Label htmlFor="expense-fx-rate" className="text-xs font-semibold">
                  單筆實扣匯率覆寫（1 {form.currency} = ? {baseCurrency}）
                </Label>
                {convertedBasePreview !== null ? (
                  <span className="font-mono text-xs font-semibold text-foreground tabular-nums">
                    約 {formatMinorAmount(convertedBasePreview, baseCurrency)}
                  </span>
                ) : (
                  <span className="font-mono text-[11px] text-muted-foreground">
                    無可用參考匯率
                  </span>
                )}
              </div>

              <Input
                id="expense-fx-rate"
                type="text"
                inputMode="decimal"
                placeholder={
                  lockedFxRates[form.currency]
                    ? `留空沿用鎖匯 ${formatRateNumber(lockedFxRates[form.currency]!)}`
                    : liveRatesToBase?.[form.currency]
                      ? `留空沿用參考 ${formatRateNumber(liveRatesToBase[form.currency]!)}`
                      : "留空（可稍後補設匯率）"
                }
                disabled={isSubmitting}
                className="bg-surface font-mono text-xs tabular-nums"
                value={form.exchangeRateOverride}
                onChange={(e) =>
                  setForm({ ...form, exchangeRateOverride: e.target.value })
                }
              />

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-muted-foreground">
                <span>
                  目前生效來源：
                  <strong className="font-mono text-foreground">
                    {effectiveFx.source === "override"
                      ? `單筆覆寫 (${formatRateNumber(effectiveFx.rate!)})`
                      : effectiveFx.source === "locked"
                        ? `旅程鎖匯 (${formatRateNumber(effectiveFx.rate!)})`
                        : effectiveFx.source === "live"
                          ? `Frankfurter 參考 (${formatRateNumber(effectiveFx.rate!)})`
                          : "暫無匯率（將安全標記待換算）"}
                  </strong>
                </span>

                {personalWeightedRates[form.currency] !== undefined ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    data-testid="apply-personal-fx-rate-btn"
                    disabled={isSubmitting}
                    onClick={() => {
                      const pRate = personalWeightedRates[form.currency]!;
                      setForm((prev) => ({
                        ...prev,
                        exchangeRateOverride: formatRateNumber(pRate),
                        saveAsLockedRate: false,
                      }));
                    }}
                    className="h-8 gap-1 bg-surface px-2.5 font-mono text-[11px]"
                  >
                    <Coins className="h-3 w-3" aria-hidden="true" />
                    <span>
                      帶入個人加權匯率（{formatRateNumber(personalWeightedRates[form.currency]!)}）
                    </span>
                  </Button>
                ) : null}
              </div>

              {parsedOverrideRate !== null ? (
                <label className="flex items-center gap-2 text-xs text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={form.saveAsLockedRate}
                    disabled={isSubmitting}
                    onChange={(e) =>
                      setForm({ ...form, saveAsLockedRate: e.target.checked })
                    }
                    className="h-3.5 w-3.5 rounded border-border accent-foreground"
                  />
                  <span>同時更新為此旅程 {form.currency} 的鎖定匯率</span>
                </label>
              ) : null}
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="expense-itinerary-item">連動行程項目（可選）</Label>
            <Select
              disabled={isSubmitting}
              value={form.itineraryItemId}
              onValueChange={(itineraryItemId) =>
                setForm({ ...form, itineraryItemId })
              }
            >
              <SelectTrigger id="expense-itinerary-item">
                <SelectValue placeholder="不綁定行程項目" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={NO_ITINERARY_ITEM}>
                  不綁定特定行程項目
                </SelectItem>
                {itineraryItems.map((item) => (
                  <SelectItem key={item.id} value={item.id}>
                    [{CATEGORY_META[item.category].label}] {item.title}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>

          {!form.isPersonal ? (
            <>
              {/* Payers Section (hidden when paid by Cash Kitty custodian) */}
              {!selectedKitty ? (
              <div className="space-y-3 rounded-md border border-border bg-card p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold tracking-wider text-foreground uppercase">
                    付款／墊付方式
                  </span>

                  <div className="inline-flex rounded-md border border-border bg-surface p-0.5">
                    <Button
                      type="button"
                      size="sm"
                      data-testid="payer-mode-single"
                      variant={form.payerMode === "single" ? "default" : "ghost"}
                      disabled={isSubmitting}
                      onClick={() => setForm({ ...form, payerMode: "single" })}
                      className="h-7 gap-1 px-2.5 text-xs"
                    >
                      <UserCheck className="h-3 w-3" aria-hidden="true" />
                      <span>單人付款</span>
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      data-testid="payer-mode-multi"
                      variant={form.payerMode === "multi" ? "default" : "ghost"}
                      disabled={isSubmitting}
                      onClick={() => setForm({ ...form, payerMode: "multi" })}
                      className="h-7 gap-1 px-2.5 text-xs"
                    >
                      <Users className="h-3 w-3" aria-hidden="true" />
                      <span>多人墊付</span>
                    </Button>
                  </div>
                </div>

                {form.payerMode === "single" ? (
                  <Select
                    disabled={isSubmitting}
                    value={form.paidByUserId}
                    onValueChange={(paidByUserId) =>
                      setForm({ ...form, paidByUserId })
                    }
                  >
                    <SelectTrigger id="expense-payer" className="bg-surface">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {participants.map((p) => (
                        <SelectItem key={p.userId} value={p.userId}>
                          {p.userName}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : (
                  <div className="space-y-2">
                    {participants.map((p) => (
                      <div
                        key={p.userId}
                        className="flex items-center justify-between gap-3"
                      >
                        <Label
                          htmlFor={`multi-payer-${p.userId}`}
                          className="min-w-0 flex-1 truncate text-xs"
                        >
                          {p.userName}
                        </Label>
                        <Input
                          id={`multi-payer-${p.userId}`}
                          type="text"
                          inputMode="decimal"
                          placeholder="0"
                          disabled={isSubmitting}
                          className="h-8 w-32 bg-surface text-right font-mono text-xs tabular-nums"
                          value={form.multiPayers[p.userId] ?? ""}
                          onChange={(e) =>
                            setForm((prev) => ({
                              ...prev,
                              multiPayers: {
                                ...prev.multiPayers,
                                [p.userId]: e.target.value,
                              },
                            }))
                          }
                        />
                      </div>
                    ))}
                    {multiPayerSummary ? (
                      <p
                        className={cn(
                          "font-mono text-[11px] tabular-nums",
                          multiPayerSummary.diffMinor === 0 &&
                            !multiPayerSummary.hasInvalid
                            ? "text-[color:var(--stamp-lodging)]"
                            : "text-[color:var(--stamp-food)]",
                        )}
                      >
                        {multiPayerSummary.hasInvalid
                          ? "請輸入有效的墊付金額"
                          : multiPayerSummary.diffMinor === null
                            ? "請先輸入上方消費金額"
                            : multiPayerSummary.diffMinor === 0
                              ? `墊付總和一致（${formatMinorAmount(multiPayerSummary.sumMinor, form.currency)}）`
                              : multiPayerSummary.diffMinor > 0
                                ? `尚差 ${formatMinorAmount(multiPayerSummary.diffMinor, form.currency)}`
                                : `超出 ${formatMinorAmount(Math.abs(multiPayerSummary.diffMinor), form.currency)}`}
                      </p>
                    ) : null}
                  </div>
                )}
              </div>
              ) : null}

              {/* Split Mode & Participants */}
              <div className="space-y-3 rounded-md border border-border bg-card p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="font-mono text-xs font-semibold tracking-wider text-foreground uppercase">
                    分攤方式
                  </span>

                  <div className="inline-flex rounded-md border border-border bg-surface p-0.5">
                    <Button
                      type="button"
                      size="sm"
                      data-testid="split-mode-equal"
                      variant={form.splitMode === "equal" ? "default" : "ghost"}
                      disabled={isSubmitting}
                      onClick={() => setForm({ ...form, splitMode: "equal" })}
                      className="h-7 px-2.5 text-xs"
                    >
                      平分
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      data-testid="split-mode-ratio"
                      variant={form.splitMode === "ratio" ? "default" : "ghost"}
                      disabled={isSubmitting}
                      onClick={() => setForm({ ...form, splitMode: "ratio" })}
                      className="h-7 px-2.5 text-xs"
                    >
                      按比例
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      data-testid="split-mode-exact"
                      variant={form.splitMode === "exact" ? "default" : "ghost"}
                      disabled={isSubmitting}
                      onClick={() => setForm({ ...form, splitMode: "exact" })}
                      className="h-7 px-2.5 text-xs"
                    >
                      指定金額
                    </Button>
                  </div>
                </div>

                {/* Split Presets Quick Bar */}
                <div
                  data-testid="split-presets-bar"
                  className="space-y-2 rounded-sm border border-dashed border-border bg-surface px-2.5 py-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <span className="font-mono text-[10px] font-semibold tracking-wider text-muted-foreground uppercase">
                      常用分帳組合模板
                    </span>
                    <button
                      type="button"
                      data-testid="save-split-preset-toggle"
                      onClick={() => setSavePresetOpen((prev) => !prev)}
                      className="inline-flex items-center gap-1 font-mono text-[11px] font-medium text-foreground hover:underline"
                    >
                      <BookmarkPlus className="h-3 w-3" aria-hidden="true" />
                      <span>存為模板</span>
                    </button>
                  </div>

                  {splitPresets.length > 0 ? (
                    <div className="flex flex-wrap items-center gap-1.5">
                      {splitPresets.map((preset) => (
                        <div
                          key={preset.id}
                          className="inline-flex items-center overflow-hidden rounded-sm border border-border bg-card"
                        >
                          <button
                            type="button"
                            data-testid={`apply-split-preset-${preset.id}`}
                            onClick={() => handleApplySplitPreset(preset)}
                            className="px-2.5 py-1.5 text-xs font-medium text-foreground hover:bg-accent"
                          >
                            {preset.name}
                          </button>
                          <button
                            type="button"
                            aria-label={`刪除分帳模板 ${preset.name}`}
                            onClick={() => handleDeletePreset(preset)}
                            className="border-l border-border px-1.5 py-1.5 text-muted-foreground hover:text-destructive"
                          >
                            <Trash2 className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="text-[11px] text-muted-foreground">
                      尚未儲存分帳模板，選定下方的成員與比例後可點「存為模板」。
                    </p>
                  )}

                  {savePresetOpen ? (
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <Input
                        type="text"
                        data-testid="split-preset-name-input"
                        maxLength={80}
                        disabled={isSavingPreset}
                        placeholder="模板名稱（如：全員均分 / 自駕組）"
                        value={presetNameDraft}
                        onChange={(e) => setPresetNameDraft(e.target.value)}
                        className="h-8 min-w-[160px] flex-1 bg-card text-xs"
                      />
                      <Button
                        type="button"
                        size="sm"
                        data-testid="split-preset-save-btn"
                        disabled={isSavingPreset}
                        onClick={handleSaveCurrentAsPreset}
                        className="h-8 px-3 text-xs"
                      >
                        {isSavingPreset ? (
                          <Loader2 className="h-3 w-3 animate-spin" aria-hidden="true" />
                        ) : null}
                        <span>儲存</span>
                      </Button>
                    </div>
                  ) : null}
                </div>

                {form.splitMode === "equal" ? (
                  <div className="space-y-2">
                    <div className="flex flex-wrap gap-1.5">
                      {participants.map((p) => {
                        const selected = form.equalUserIds.includes(p.userId);
                        return (
                          <Button
                            key={p.userId}
                            type="button"
                            size="sm"
                            variant={selected ? "default" : "outline"}
                            disabled={isSubmitting}
                            onClick={() => toggleEqualParticipant(p.userId)}
                            className={cn(
                              "h-7 gap-1 px-2.5 text-xs",
                              !selected && "bg-surface",
                            )}
                          >
                            {selected ? (
                              <Check className="h-3 w-3" aria-hidden="true" />
                            ) : null}
                            <span>{p.userName}</span>
                          </Button>
                        );
                      })}
                    </div>

                    {splitPreview ? (
                      <p
                        data-testid="split-preview"
                        className="font-mono text-[11px] text-muted-foreground tabular-nums"
                      >
                        明細預覽：
                        {splitPreview
                          .map(
                            (s) =>
                              `${s.userName} ${formatMinorAmount(s.shareMinor, form.currency)}`,
                          )
                          .join(" · ")}
                      </p>
                    ) : (
                      <p className="font-mono text-[11px] text-muted-foreground">
                        請輸入金額並選擇至少一位分攤成員
                      </p>
                    )}
                  </div>
                ) : form.splitMode === "ratio" ? (
                  <div className="space-y-2">
                    {participants.map((p) => (
                      <div
                        key={p.userId}
                        className="flex items-center justify-between gap-3"
                      >
                        <Label
                          htmlFor={`ratio-weight-${p.userId}`}
                          className="min-w-0 flex-1 truncate text-xs"
                        >
                          {p.userName}
                        </Label>
                        <div className="flex items-center gap-1.5">
                          <Input
                            id={`ratio-weight-${p.userId}`}
                            type="text"
                            inputMode="decimal"
                            placeholder="1"
                            disabled={isSubmitting}
                            className="h-8 w-24 bg-surface text-right font-mono text-xs tabular-nums"
                            value={form.ratioWeights[p.userId] ?? ""}
                            onChange={(e) =>
                              setForm((prev) => ({
                                ...prev,
                                ratioWeights: {
                                  ...prev.ratioWeights,
                                  [p.userId]: e.target.value,
                                },
                              }))
                            }
                          />
                          <span className="font-mono text-[11px] text-muted-foreground">
                            份
                          </span>
                        </div>
                      </div>
                    ))}

                    {splitPreview ? (
                      <p
                        data-testid="split-preview"
                        className="font-mono text-[11px] text-muted-foreground tabular-nums"
                      >
                        含稅實得：
                        {splitPreview
                          .map(
                            (s) =>
                              `${s.userName} ${formatMinorAmount(s.shareMinor, form.currency)}`,
                          )
                          .join(" · ")}
                      </p>
                    ) : (
                      <p className="font-mono text-[11px] text-muted-foreground">
                        填寫 0 表示不參與此筆分攤；除不盡餘數將依序自動分配。
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {participants.map((p) => (
                      <div
                        key={p.userId}
                        className="flex items-center justify-between gap-3"
                      >
                        <Label
                          htmlFor={`custom-share-${p.userId}`}
                          className="min-w-0 flex-1 truncate text-xs"
                        >
                          {p.userName}
                        </Label>
                        <Input
                          id={`custom-share-${p.userId}`}
                          type="text"
                          inputMode="decimal"
                          placeholder="0"
                          disabled={isSubmitting}
                          className="h-8 w-32 bg-surface text-right font-mono text-xs tabular-nums"
                          value={form.exactShares[p.userId] ?? ""}
                          onChange={(e) =>
                            setForm((prev) => ({
                              ...prev,
                              exactShares: {
                                ...prev.exactShares,
                                [p.userId]: e.target.value,
                              },
                            }))
                          }
                        />
                      </div>
                    ))}

                    {exactValidation ? (
                      <p
                        className={cn(
                          "font-mono text-[11px] tabular-nums",
                          exactValidation.diffMinor === 0 &&
                            !exactValidation.hasInvalid
                            ? "text-[color:var(--stamp-lodging)]"
                            : "text-[color:var(--stamp-food)]",
                        )}
                      >
                        {exactValidation.hasInvalid
                          ? "請輸入有效數字金額"
                          : exactValidation.diffMinor === null
                            ? "請先輸入上方消費金額"
                            : exactValidation.diffMinor === 0
                              ? `分攤總和一致（${formatMinorAmount(exactValidation.sumMinor, form.currency)}）`
                              : exactValidation.diffMinor > 0
                                ? `尚差 ${formatMinorAmount(exactValidation.diffMinor, form.currency)}`
                                : `超出 ${formatMinorAmount(Math.abs(exactValidation.diffMinor), form.currency)}`}
                      </p>
                    ) : null}
                  </div>
                )}
              </div>
            </>
          ) : null}

          <div className="space-y-1.5">
            <Label htmlFor="expense-notes">備註（可選）</Label>
            <Textarea
              id="expense-notes"
              placeholder="付款備忘、單據明細或折讓說明"
              maxLength={1000}
              disabled={isSubmitting}
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
            />
          </div>

          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              disabled={isSubmitting}
              onClick={() => onOpenChange(false)}
            >
              取消
            </Button>
            <Button type="submit" disabled={isSubmitting}>
              {isSubmitting ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : null}
              <span>{editingExpense ? "儲存修改" : "新增支出"}</span>
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
