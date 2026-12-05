export interface MemberBalance {
  userId: string;
  userName: string;
  paidMinor: number;
  shareMinor: number;
  netMinor: number;
}

export interface SettlementTransfer {
  fromUserId: string;
  fromUserName: string;
  toUserId: string;
  toUserName: string;
  amountMinor: number;
}

export interface TripSettlement {
  balances: MemberBalance[];
  transfers: SettlementTransfer[];
}

export function allocateEqualSplitMinor(
  totalMinor: number,
  count: number,
): number[] {
  if (count <= 0) {
    return [];
  }

  const base = Math.floor(totalMinor / count);
  const remainder = totalMinor % count;
  return Array.from({ length: count }, (_, index) =>
    index < remainder ? base + 1 : base,
  );
}

/**
 * Allocates `totalBaseMinor` across items proportionally to `shareMinors`
 * using Hamilton's largest-remainder method with BigInt precision so the sum
 * strictly equals `totalBaseMinor`.
 */
export function allocateBaseSplitsMinor(
  shareMinors: number[],
  totalBaseMinor: number,
): number[] {
  if (shareMinors.length === 0) {
    return [];
  }

  const totalShare = shareMinors.reduce((sum, val) => sum + BigInt(val), 0n);
  if (totalShare <= 0n || totalBaseMinor === 0) {
    return shareMinors.map(() => 0);
  }

  const totalBaseBig = BigInt(totalBaseMinor);
  const entries = shareMinors.map((share, index) => {
    const product = BigInt(share) * totalBaseBig;
    const quotient = Number(product / totalShare);
    const remainder = product % totalShare;
    return { index, quotient, remainder };
  });

  const assignedSum = entries.reduce((sum, e) => sum + e.quotient, 0);
  let remaining = totalBaseMinor - assignedSum;

  const sortedByRemainder = [...entries].sort((a, b) => {
    if (a.remainder > b.remainder) return -1;
    if (a.remainder < b.remainder) return 1;
    return a.index - b.index;
  });

  const result = entries.map((e) => e.quotient);
  for (let i = 0; i < sortedByRemainder.length && remaining > 0; i += 1) {
    const target = sortedByRemainder[i]!;
    result[target.index] = (result[target.index] ?? 0) + 1;
    remaining -= 1;
  }

  return result;
}

export function computeTripSettlement(params: {
  members: Array<{ userId: string; userName: string }>;
  expenses: Array<{
    paidByUserId: string;
    baseAmountMinor: number;
    splits: Array<{ userId: string; baseShareMinor: number }>;
  }>;
  extraUserNames?: Record<string, string>;
}): TripSettlement {
  const balanceMap = new Map<string, MemberBalance>();

  function ensureUser(userId: string): MemberBalance {
    const existing = balanceMap.get(userId);
    if (existing) {
      return existing;
    }
    const created: MemberBalance = {
      userId,
      userName: params.extraUserNames?.[userId] ?? "已退出成員",
      paidMinor: 0,
      shareMinor: 0,
      netMinor: 0,
    };
    balanceMap.set(userId, created);
    return created;
  }

  for (const member of params.members) {
    balanceMap.set(member.userId, {
      userId: member.userId,
      userName: member.userName,
      paidMinor: 0,
      shareMinor: 0,
      netMinor: 0,
    });
  }

  for (const expense of params.expenses) {
    const payer = ensureUser(expense.paidByUserId);
    payer.paidMinor += expense.baseAmountMinor;

    for (const split of expense.splits) {
      const participant = ensureUser(split.userId);
      participant.shareMinor += split.baseShareMinor;
    }
  }

  const balances = Array.from(balanceMap.values()).map((entry) => ({
    ...entry,
    netMinor: entry.paidMinor - entry.shareMinor,
  }));

  const creditors = balances
    .filter((b) => b.netMinor > 0)
    .map((b) => ({
      userId: b.userId,
      userName: b.userName,
      amount: b.netMinor,
    }));

  const debtors = balances
    .filter((b) => b.netMinor < 0)
    .map((b) => ({
      userId: b.userId,
      userName: b.userName,
      amount: -b.netMinor,
    }));

  const transfers: SettlementTransfer[] = [];

  // Phase 1: Exact-pair matching to reduce unnecessary multi-hop transfers
  for (const debtor of debtors) {
    if (debtor.amount <= 0) continue;
    const exactCreditor = creditors.find(
      (c) => c.amount > 0 && c.amount === debtor.amount,
    );
    if (exactCreditor) {
      transfers.push({
        fromUserId: debtor.userId,
        fromUserName: debtor.userName,
        toUserId: exactCreditor.userId,
        toUserName: exactCreditor.userName,
        amountMinor: debtor.amount,
      });
      debtor.amount = 0;
      exactCreditor.amount = 0;
    }
  }

  // Phase 2: Greedy largest-debtor to largest-creditor settlement
  const remainingDebtors = debtors
    .filter((d) => d.amount > 0)
    .sort((a, b) => b.amount - a.amount || a.userId.localeCompare(b.userId));
  const remainingCreditors = creditors
    .filter((c) => c.amount > 0)
    .sort((a, b) => b.amount - a.amount || a.userId.localeCompare(b.userId));

  let dIdx = 0;
  let cIdx = 0;

  while (dIdx < remainingDebtors.length && cIdx < remainingCreditors.length) {
    const debtor = remainingDebtors[dIdx]!;
    const creditor = remainingCreditors[cIdx]!;
    const transferAmount = Math.min(debtor.amount, creditor.amount);

    if (transferAmount > 0) {
      transfers.push({
        fromUserId: debtor.userId,
        fromUserName: debtor.userName,
        toUserId: creditor.userId,
        toUserName: creditor.userName,
        amountMinor: transferAmount,
      });
      debtor.amount -= transferAmount;
      creditor.amount -= transferAmount;
    }

    if (debtor.amount === 0) {
      dIdx += 1;
    }
    if (creditor.amount === 0) {
      cIdx += 1;
    }
  }

  return { balances, transfers };
}
