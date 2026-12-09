import { Prisma, prisma } from "@nesicle/db";
import {
  advertiserPaymentDueDate,
  BANK_ACCOUNT_TYPE_LABEL_JA,
  closingMonthOf,
  effectivePartnerPaymentDate,
  firstDayOfMonth,
  formatInquiryNumber,
  formatYmdJa,
  isAwaitingAdvertiserPayment,
  jstDate,
  nextMonth,
  PAYOUT_METHOD_LABEL_JA,
} from "@nesicle/shared";
import { logEvent } from "./events.js";
import { notifyReferrer } from "./lineNotify.js";
import { dateOfYmd, effectivePayoutMethod, ymdOf, type Who } from "./outcome.js";

/**
 * 成果報酬の支払と、広告主からの入金(成果発生日の月末締め)。
 *
 * - 広告主 → 当社: 翌月20日まで。期日を過ぎてから判明した成果は、運営が追加請求として別の期日で請求する
 * - 当社 → パートナー: 翌月末日。広告主からの入金確認が前提。支払期日は自動では翌月以降にずらさない
 * - 入金期日を過ぎても入金がなければ「広告主からの入金待ち」(支払予定日は未定)としてパートナーに知らせ、
 *   入金確認後に運営が支払予定日を設定してパートナーに知らせる
 * - 同じパートナーへの同じ日の支払は合算する(成果報酬 + 追加報酬 - 相殺する返還)
 * - 支払の留保・要確認・重複候補・報酬金額未確定のものは支払の対象にしない
 */

export const paymentApplicationInclude = {
  applicant: true,
  case: { include: { company: true } },
  referralLink: { include: { referrer: { include: { referrerProfile: { include: { bankAccount: true } } } } } },
  adjustments: true,
} satisfies Prisma.ApplicationInclude;

export type PaymentApplication = Prisma.ApplicationGetPayload<{ include: typeof paymentApplicationInclude }>;

export const monthOf = (d: Date | null): string | null => ymdOf(d)?.slice(0, 7) ?? null;

/** 成果発生日がその月に入る条件 */
export function outcomeDateInMonth(month: string): Prisma.DateTimeNullableFilter {
  return { gte: dateOfYmd(firstDayOfMonth(month)), lt: dateOfYmd(firstDayOfMonth(nextMonth(month))) };
}

/** 成果報酬の支払予定日(未定なら null) */
export function rewardPaymentDate(
  a: Pick<PaymentApplication, "outcomeDate" | "advertiserPaidAt" | "scheduledPaymentDate" | "extraBillingDueDate">,
  today: string,
): string | null {
  const outcomeDate = ymdOf(a.outcomeDate);
  if (!outcomeDate) return null;
  return effectivePartnerPaymentDate(
    {
      outcomeDate,
      advertiserPaid: a.advertiserPaidAt !== null,
      scheduledPaymentDate: ymdOf(a.scheduledPaymentDate),
      extraBilling: a.extraBillingDueDate !== null,
    },
    today,
  );
}

/** 支払の対象にできない理由(なければ null) */
export function blockedReason(
  a: Pick<
    PaymentApplication,
    "rewardAmount" | "outcomeDate" | "needsReview" | "paymentHoldReason" | "duplicateStatus"
  >,
): string | null {
  if (a.paymentHoldReason) return `支払の留保: ${a.paymentHoldReason}`;
  if (a.needsReview) return "要確認";
  if (a.duplicateStatus === "CANDIDATE") return "重複候補";
  if (a.rewardAmount === null) return "報酬金額未確定";
  if (!a.outcomeDate) return "成果発生日が未設定";
  return null;
}

export function destinationOf(
  profile: PaymentApplication["referralLink"]["referrer"]["referrerProfile"],
  method: "BANK_TRANSFER" | "DIGITAL_GIFT" | null,
): string {
  if (!profile || !method) return "";
  if (method === "DIGITAL_GIFT") return profile.giftEmail;
  const b = profile.bankAccount;
  return b ? `${b.bankName} ${b.branchName} ${BANK_ACCOUNT_TYPE_LABEL_JA[b.accountType]} ${b.accountNumber} ${b.accountHolder}` : "";
}

/** パートナーの支払の明細1行(成果報酬・追加報酬・相殺する返還) */
export interface PayoutLine {
  kind: "REWARD" | "ADDITIONAL" | "CLAWBACK";
  id: string;
  applicationId: string;
  inquiryNumber: string;
  caseTitle: string;
  companyName: string;
  applicantName: string;
  outcomeDate: string | null;
  // 支払額(返還の相殺はマイナス)。報酬金額未確定なら null
  amount: number | null;
  reason: string;
  advertiserPaid: boolean;
  // 支払予定日(未定なら null)。運営が設定した日なら overridden
  scheduledDate: string | null;
  overridden: boolean;
  blockedReason: string | null;
}

function rewardLine(a: PaymentApplication, today: string): PayoutLine {
  return {
    kind: "REWARD",
    id: a.id,
    applicationId: a.id,
    inquiryNumber: formatInquiryNumber(a.applicant.inquiryNumber, a.inquirySeq),
    caseTitle: a.case.title,
    companyName: a.case.company.name,
    applicantName: a.applicant.fullName,
    outcomeDate: ymdOf(a.outcomeDate),
    amount: a.rewardAmount,
    reason: "",
    advertiserPaid: a.advertiserPaidAt !== null,
    scheduledDate: rewardPaymentDate(a, today),
    overridden: a.scheduledPaymentDate !== null,
    blockedReason: blockedReason(a),
  };
}

function adjustmentLine(a: PaymentApplication, adj: PaymentApplication["adjustments"][number]): PayoutLine {
  return {
    kind: adj.type === "ADDITIONAL" ? "ADDITIONAL" : "CLAWBACK",
    id: adj.id,
    applicationId: a.id,
    inquiryNumber: formatInquiryNumber(a.applicant.inquiryNumber, a.inquirySeq),
    caseTitle: a.case.title,
    companyName: a.case.company.name,
    applicantName: a.applicant.fullName,
    outcomeDate: ymdOf(a.outcomeDate),
    amount: adj.type === "ADDITIONAL" ? adj.amount : -adj.amount,
    reason: adj.reason,
    advertiserPaid: adj.advertiserPaidAt !== null,
    scheduledDate: ymdOf(adj.scheduledPaymentDate),
    overridden: adj.scheduledPaymentDate !== null,
    blockedReason: a.paymentHoldReason ? `支払の留保: ${a.paymentHoldReason}` : null,
  };
}

/** パートナーごとの、まだ支払っていない報酬(支払予定日ごと・入金待ち・保留)と未精算の返還 */
export async function loadPartnerPayouts(today: string = jstDate()) {
  const apps = await prisma.application.findMany({
    where: {
      OR: [
        { rewardStatus: "CONFIRMED", payoutRequestId: null },
        { adjustments: { some: { status: "OPEN" } } },
      ],
    },
    include: paymentApplicationInclude,
    orderBy: [{ outcomeDate: "asc" }, { createdAt: "asc" }],
  });

  type Partner = {
    userId: string;
    displayName: string;
    fullName: string;
    withdrawn: boolean;
    method: "BANK_TRANSFER" | "DIGITAL_GIFT" | null;
    destination: string;
    lines: PayoutLine[];
    clawbacks: PayoutLine[];
  };
  const partners = new Map<string, Partner>();
  for (const a of apps) {
    const user = a.referralLink.referrer;
    const method = effectivePayoutMethod(user.referrerProfile);
    const p =
      partners.get(user.id) ??
      ({
        userId: user.id,
        displayName: user.displayName,
        fullName: user.referrerProfile?.fullName ?? "",
        withdrawn: user.withdrawnAt !== null,
        method,
        destination: destinationOf(user.referrerProfile, method),
        lines: [],
        clawbacks: [],
      } satisfies Partner);
    if (a.rewardStatus === "CONFIRMED" && !a.payoutRequestId && a.outcomeDate) p.lines.push(rewardLine(a, today));
    for (const adj of a.adjustments) {
      if (adj.status !== "OPEN") continue;
      if (adj.type === "ADDITIONAL") p.lines.push(adjustmentLine(a, adj));
      else p.clawbacks.push({ ...adjustmentLine(a, adj), blockedReason: adj.offsetPending ? null : "返還待ち(相殺しない)" });
    }
    partners.set(user.id, p);
  }

  const groups: Array<{
    userId: string;
    displayName: string;
    fullName: string;
    withdrawn: boolean;
    method: Partner["method"];
    destination: string;
    scheduledDate: string;
    overdue: boolean;
    lines: PayoutLine[];
    // 広告主から入金確認済みの合計(支払える額)と、入金待ちの合計
    receivedTotal: number;
    unreceivedTotal: number;
    // 相殺する返還(この支払日の支払から差し引く。支払額が足りなければ次回)
    offsets: PayoutLine[];
  }> = [];
  const waiting: Array<{ userId: string; displayName: string; fullName: string; lines: PayoutLine[] }> = [];
  const blocked: PayoutLine[] = [];
  const clawbacks: Array<{ userId: string; displayName: string; lines: PayoutLine[] }> = [];

  for (const p of partners.values()) {
    const byDate = new Map<string, PayoutLine[]>();
    const undated: PayoutLine[] = [];
    for (const line of p.lines) {
      if (line.blockedReason) {
        blocked.push(line);
        continue;
      }
      if (!line.scheduledDate) {
        undated.push(line);
        continue;
      }
      const list = byDate.get(line.scheduledDate) ?? [];
      list.push(line);
      byDate.set(line.scheduledDate, list);
    }
    const offsets = p.clawbacks.filter((c) => !c.blockedReason);
    const dates = [...byDate.keys()].sort();
    dates.forEach((date, i) => {
      const lines = byDate.get(date)!;
      groups.push({
        userId: p.userId,
        displayName: p.displayName,
        fullName: p.fullName,
        withdrawn: p.withdrawn,
        method: p.method,
        destination: p.destination,
        scheduledDate: date,
        overdue: date < today,
        lines,
        receivedTotal: lines.filter((l) => l.advertiserPaid).reduce((s, l) => s + (l.amount ?? 0), 0),
        unreceivedTotal: lines.filter((l) => !l.advertiserPaid).reduce((s, l) => s + (l.amount ?? 0), 0),
        // 相殺は最も早い支払日にまとめて表示する
        offsets: i === 0 ? offsets : [],
      });
    });
    if (undated.length) waiting.push({ userId: p.userId, displayName: p.displayName, fullName: p.fullName, lines: undated });
    if (p.clawbacks.length) clawbacks.push({ userId: p.userId, displayName: p.displayName, lines: p.clawbacks });
  }
  groups.sort((x, y) => x.scheduledDate.localeCompare(y.scheduledDate) || x.displayName.localeCompare(y.displayName, "ja"));
  return { today, groups, waiting, blocked, clawbacks };
}

export class PaymentError extends Error {}

/**
 * 支払予定日を設定する(広告主からの入金確認後)。パートナーに支払予定日を知らせる。
 * allowUnreceived: 入金が未確認でも設定する(当社の判断による立替払い)
 */
export async function setPaymentDate(
  p: { userId: string; date: string; applicationIds: string[]; adjustmentIds: string[]; allowUnreceived: boolean },
  who: Who,
): Promise<{ count: number; amount: number }> {
  const apps = await prisma.application.findMany({
    where: {
      id: { in: p.applicationIds },
      referralLink: { referrerId: p.userId },
      rewardStatus: "CONFIRMED",
      payoutRequestId: null,
      rewardAmount: { not: null },
    },
  });
  const adjs = await prisma.rewardAdjustment.findMany({
    where: { id: { in: p.adjustmentIds }, type: "ADDITIONAL", status: "OPEN", application: { referralLink: { referrerId: p.userId } } },
  });
  if (apps.length !== p.applicationIds.length || adjs.length !== p.adjustmentIds.length) {
    throw new PaymentError("対象の報酬が見つからないか、すでに支払済みです。");
  }
  if (!p.allowUnreceived && (apps.some((a) => !a.advertiserPaidAt) || adjs.some((x) => !x.advertiserPaidAt))) {
    throw new PaymentError("広告主からの入金が未確認の報酬が含まれています。");
  }
  if (apps.length + adjs.length === 0) throw new PaymentError("対象の報酬を選んでください。");
  const date = dateOfYmd(p.date);
  await prisma.$transaction([
    prisma.application.updateMany({ where: { id: { in: apps.map((a) => a.id) } }, data: { scheduledPaymentDate: date } }),
    prisma.rewardAdjustment.updateMany({ where: { id: { in: adjs.map((x) => x.id) } }, data: { scheduledPaymentDate: date } }),
  ]);
  const amount = apps.reduce((s, a) => s + (a.rewardAmount ?? 0), 0) + adjs.reduce((s, x) => s + x.amount, 0);
  for (const a of apps) {
    await logEvent(a.id, { ...who, type: "PAYMENT", message: `支払予定日を ${formatYmdJa(p.date)} に設定${p.allowUnreceived ? "(入金未確認・立替)" : ""}` });
  }
  for (const x of adjs) {
    await logEvent(x.applicationId, { ...who, type: "PAYMENT", message: `追加報酬(${x.amount.toLocaleString("ja-JP")}円)の支払予定日を ${formatYmdJa(p.date)} に設定` });
  }
  await notifyReferrer(
    p.userId,
    `報酬のお支払い予定日が決まりました。${formatYmdJa(p.date)}に${amount.toLocaleString("ja-JP")}円(${apps.length + adjs.length}件)をお支払いします。`,
  );
  return { count: apps.length + adjs.length, amount };
}

/**
 * パートナーの、その支払日の報酬を支払済みにする(合算して1件の支払記録にする)。広告主から入金確認済みのもの
 * (includeUnreceived なら入金待ちも。立替払い)。相殺予定の返還は、支払額が足りれば差し引く。
 */
export async function payPartner(
  p: { userId: string; scheduledDate: string; includeUnreceived: boolean },
  who: Who,
) {
  const today = jstDate();
  const profile = await prisma.referrerProfile.findUnique({ where: { userId: p.userId }, include: { bankAccount: true } });
  const method = effectivePayoutMethod(profile);
  if (!method) throw new PaymentError("このパートナーは報酬の受取方法を登録していません。");
  const destination = destinationOf(profile, method);
  if (!destination) throw new PaymentError("受取先(口座またはメールアドレス)が登録されていません。");

  const record = await prisma.$transaction(async (tx) => {
    const apps = await tx.application.findMany({
      where: { referralLink: { referrerId: p.userId }, rewardStatus: "CONFIRMED", payoutRequestId: null },
      include: paymentApplicationInclude,
    });
    const rewards = apps.filter(
      (a) => !blockedReason(a) && rewardPaymentDate(a, today) === p.scheduledDate && (p.includeUnreceived || a.advertiserPaidAt),
    );
    const additional = await tx.rewardAdjustment.findMany({
      where: {
        type: "ADDITIONAL",
        status: "OPEN",
        scheduledPaymentDate: dateOfYmd(p.scheduledDate),
        application: { referralLink: { referrerId: p.userId }, paymentHoldReason: null },
        ...(p.includeUnreceived ? {} : { advertiserPaidAt: { not: null } }),
      },
    });
    const gross = rewards.reduce((s, a) => s + (a.rewardAmount ?? 0), 0) + additional.reduce((s, x) => s + x.amount, 0);
    if (rewards.length + additional.length === 0) {
      throw new PaymentError(p.includeUnreceived ? "支払う報酬がありません。" : "広告主からの入金を確認済みの報酬がありません。");
    }
    // 相殺する返還(古い順に、支払額が足りる分だけ)
    const openOffsets = await tx.rewardAdjustment.findMany({
      where: { type: "CLAWBACK", status: "OPEN", offsetPending: true, application: { referralLink: { referrerId: p.userId } } },
      orderBy: { createdAt: "asc" },
    });
    let net = gross;
    const offsets: typeof openOffsets = [];
    for (const c of openOffsets) {
      if (net >= c.amount) {
        net -= c.amount;
        offsets.push(c);
      }
    }
    const now = new Date();
    const created = await tx.payoutRequest.create({
      data: {
        userId: p.userId,
        amount: net,
        method,
        status: "PAID",
        requestedAt: now,
        paidAt: now,
        scheduledDate: dateOfYmd(p.scheduledDate),
        destination,
      },
    });
    const claimed = await tx.application.updateMany({
      where: { id: { in: rewards.map((a) => a.id) }, payoutRequestId: null, rewardStatus: "CONFIRMED" },
      data: { payoutRequestId: created.id, rewardStatus: "PAID" },
    });
    if (claimed.count !== rewards.length) throw new PaymentError("対象の報酬が更新されました。画面を再読み込みしてください。");
    await tx.rewardAdjustment.updateMany({
      where: { id: { in: additional.map((x) => x.id) } },
      data: { status: "SETTLED", settledVia: "PAID", settledAt: now, payoutRequestId: created.id },
    });
    await tx.rewardAdjustment.updateMany({
      where: { id: { in: offsets.map((x) => x.id) } },
      data: { status: "SETTLED", settledVia: "OFFSET", settledAt: now, payoutRequestId: created.id },
    });
    return { created, rewards, additional, offsets, gross, net };
  });

  const label = PAYOUT_METHOD_LABEL_JA[method];
  for (const a of record.rewards) {
    await logEvent(a.id, { ...who, type: "PAYMENT", message: `報酬を支払済み(${(a.rewardAmount ?? 0).toLocaleString("ja-JP")}円・${label}${a.advertiserPaidAt ? "" : "・立替"})` });
  }
  for (const x of record.additional) {
    await logEvent(x.applicationId, { ...who, type: "PAYMENT", message: `追加報酬を支払済み(${x.amount.toLocaleString("ja-JP")}円)` });
  }
  for (const x of record.offsets) {
    await logEvent(x.applicationId, { ...who, type: "PAYMENT", message: `返還(${x.amount.toLocaleString("ja-JP")}円)を支払と相殺` });
  }
  const giftNote = method === "DIGITAL_GIFT" ? "デジタルギフトは、ご登録のメールアドレスにお送りしています。" : "";
  const offsetNote = record.offsets.length
    ? `(報酬 ${record.gross.toLocaleString("ja-JP")}円から、返還分 ${(record.gross - record.net).toLocaleString("ja-JP")}円を差し引いています)`
    : "";
  await notifyReferrer(
    p.userId,
    `報酬をお支払いしました(${record.net.toLocaleString("ja-JP")}円・${label})。${offsetNote}${giftNote}`,
  );
  return record.created;
}

/** 支払済みにしたのを取り消す(誤って記録したとき)。毎月の支払の記録だけ。 */
export async function cancelPayout(id: string, who: Who): Promise<void> {
  const record = await prisma.payoutRequest.findUnique({ where: { id }, include: { applications: true, adjustments: true } });
  if (!record) throw new PaymentError("支払記録が見つかりません。");
  if (!record.scheduledDate) throw new PaymentError("旧方式の振込申請の記録は取り消せません。");
  await prisma.$transaction([
    prisma.application.updateMany({ where: { payoutRequestId: id }, data: { payoutRequestId: null, rewardStatus: "CONFIRMED" } }),
    prisma.rewardAdjustment.updateMany({
      where: { payoutRequestId: id },
      data: { payoutRequestId: null, status: "OPEN", settledVia: "", settledAt: null },
    }),
    prisma.payoutRequest.delete({ where: { id } }),
  ]);
  const ids = new Set([...record.applications.map((a) => a.id), ...record.adjustments.map((x) => x.applicationId)]);
  for (const applicationId of ids) {
    await logEvent(applicationId, { ...who, type: "PAYMENT", message: `支払の記録を取り消し(${record.amount.toLocaleString("ja-JP")}円)` });
  }
}

/**
 * 広告主の入金期日を過ぎても入金がない報酬を「広告主からの入金待ち(支払予定日は未定)」として、パートナーに
 * 知らせる(1件につき1回。パートナーごとにまとめる)。
 */
export async function runPaymentWaitingNotices(now: Date = new Date()): Promise<number> {
  const today = jstDate(now);
  const apps = await prisma.application.findMany({
    where: {
      rewardStatus: "CONFIRMED",
      payoutRequestId: null,
      rewardAmount: { not: null },
      outcomeDate: { not: null },
      advertiserPaidAt: null,
      scheduledPaymentDate: null,
      paymentWaitingNotifiedAt: null,
      needsReview: false,
      paymentHoldReason: null,
    },
    include: { referralLink: true, case: true },
  });
  const waiting = apps.filter((a) =>
    isAwaitingAdvertiserPayment(
      { outcomeDate: ymdOf(a.outcomeDate)!, advertiserPaid: false, extraBillingDueDate: ymdOf(a.extraBillingDueDate) },
      today,
    ),
  );
  const byPartner = new Map<string, typeof waiting>();
  for (const a of waiting) {
    const list = byPartner.get(a.referralLink.referrerId) ?? [];
    list.push(a);
    byPartner.set(a.referralLink.referrerId, list);
  }
  for (const [userId, list] of byPartner) {
    const amount = list.reduce((s, a) => s + (a.rewardAmount ?? 0), 0);
    await notifyReferrer(
      userId,
      `広告主からの入金が確認できていないため、報酬${list.length}件(${amount.toLocaleString("ja-JP")}円)のお支払い予定日は未定となりました。入金を確認しだい、お支払い予定日をお知らせします。`,
    );
    await prisma.application.updateMany({ where: { id: { in: list.map((a) => a.id) } }, data: { paymentWaitingNotifiedAt: now } });
    for (const a of list) {
      await logEvent(a.id, { actor: "SYSTEM", type: "PAYMENT", message: "広告主からの入金待ち(支払予定日は未定)をパートナーに通知" });
    }
  }
  return waiting.length;
}

// ---- 広告主からの入金 ----

export interface BillingLine {
  kind: "REWARD" | "ADDITIONAL";
  id: string;
  applicationId: string;
  inquiryNumber: string;
  caseTitle: string;
  applicantName: string;
  referrerName: string;
  outcomeDate: string | null;
  // 報酬金額未確定(割合報酬で金額の報告待ち)なら null
  amount: number | null;
  reason: string;
  advertiserPaidAt: string | null;
  // 入金期日を過ぎてから成果が確定した(追加請求が必要)
  late: boolean;
  paid: boolean;
}

export interface BillingGroup {
  key: string;
  // REGULAR: 毎月の請求 / EXTRA: 追加請求 / ADDITIONAL: 追加報酬
  kind: "REGULAR" | "EXTRA" | "ADDITIONAL";
  companyId: string;
  companyName: string;
  contactEmail: string;
  closingMonth: string | null;
  dueDate: string;
  closed: boolean;
  overdue: boolean;
  lines: BillingLine[];
  count: number;
  amount: number;
  pendingCount: number;
  receivedCount: number;
  receivedAmount: number;
  lastReceivedAt: string | null;
  status: "UNPAID" | "PARTIAL" | "RECEIVED";
  lateCount: number;
}

export async function loadBilling(month: string | null, today: string = jstDate()) {
  const apps = await prisma.application.findMany({
    where: {
      OR: [
        {
          rewardStatus: { in: ["CONFIRMED", "PAID"] },
          outcomeDate: month ? outcomeDateInMonth(month) : { not: null },
        },
        { adjustments: { some: { type: "ADDITIONAL", status: { not: "CANCELLED" } } } },
      ],
    },
    include: paymentApplicationInclude,
    orderBy: [{ outcomeDate: "asc" }, { createdAt: "asc" }],
  });

  const groups = new Map<string, BillingGroup>();
  const push = (key: string, init: () => Omit<BillingGroup, "lines" | "count" | "amount" | "pendingCount" | "receivedCount" | "receivedAmount" | "lastReceivedAt" | "status" | "lateCount">, line: BillingLine) => {
    const g =
      groups.get(key) ??
      ({ ...init(), lines: [], count: 0, amount: 0, pendingCount: 0, receivedCount: 0, receivedAmount: 0, lastReceivedAt: null, status: "UNPAID", lateCount: 0 } as BillingGroup);
    g.lines.push(line);
    groups.set(key, g);
  };

  for (const a of apps) {
    const company = a.case.company;
    const base = {
      applicationId: a.id,
      inquiryNumber: formatInquiryNumber(a.applicant.inquiryNumber, a.inquirySeq),
      caseTitle: a.case.title,
      applicantName: a.applicant.fullName,
      referrerName: a.referralLink.referrer.displayName,
      outcomeDate: ymdOf(a.outcomeDate),
    };
    const outcomeDate = ymdOf(a.outcomeDate);
    if ((a.rewardStatus === "CONFIRMED" || a.rewardStatus === "PAID") && outcomeDate && (!month || outcomeDate.startsWith(month))) {
      const m = closingMonthOf(outcomeDate);
      const extra = ymdOf(a.extraBillingDueDate);
      const due = extra ?? advertiserPaymentDueDate(m);
      const regularDue = advertiserPaymentDueDate(m);
      const confirmedDay = a.outcomeConfirmedAt ? jstDate(a.outcomeConfirmedAt) : null;
      const key = extra ? `EXTRA|${company.id}|${m}|${extra}` : `REGULAR|${company.id}|${m}`;
      push(
        key,
        () => ({
          key,
          kind: extra ? "EXTRA" : "REGULAR",
          companyId: company.id,
          companyName: company.name,
          contactEmail: company.contactEmail,
          closingMonth: m,
          dueDate: due,
          closed: today >= firstDayOfMonth(nextMonth(m)),
          overdue: false,
        }),
        {
          ...base,
          kind: "REWARD",
          id: a.id,
          amount: a.rewardAmount,
          reason: "",
          advertiserPaidAt: a.advertiserPaidAt?.toISOString() ?? null,
          late: !extra && !a.advertiserPaidAt && confirmedDay !== null && confirmedDay > regularDue,
          paid: a.rewardStatus === "PAID",
        },
      );
    }
    for (const adj of a.adjustments) {
      if (adj.type !== "ADDITIONAL" || adj.status === "CANCELLED" || !adj.billingDueDate) continue;
      const due = ymdOf(adj.billingDueDate)!;
      if (month && !due.startsWith(month) && !(outcomeDate ?? "").startsWith(month)) continue;
      const key = `ADDITIONAL|${company.id}|${due}`;
      push(
        key,
        () => ({
          key,
          kind: "ADDITIONAL",
          companyId: company.id,
          companyName: company.name,
          contactEmail: company.contactEmail,
          closingMonth: null,
          dueDate: due,
          closed: true,
          overdue: false,
        }),
        {
          ...base,
          kind: "ADDITIONAL",
          id: adj.id,
          amount: adj.amount,
          reason: adj.reason,
          advertiserPaidAt: adj.advertiserPaidAt?.toISOString() ?? null,
          late: false,
          paid: adj.status === "SETTLED",
        },
      );
    }
  }

  const result = [...groups.values()].map((g) => {
    const known = g.lines.filter((l) => l.amount !== null);
    const received = known.filter((l) => l.advertiserPaidAt);
    g.count = g.lines.length;
    g.amount = known.reduce((s, l) => s + (l.amount ?? 0), 0);
    g.pendingCount = g.lines.length - known.length;
    g.receivedCount = received.length;
    g.receivedAmount = received.reduce((s, l) => s + (l.amount ?? 0), 0);
    g.lastReceivedAt = received.map((l) => l.advertiserPaidAt!).sort().at(-1) ?? null;
    g.status = received.length === 0 ? "UNPAID" : received.length < known.length ? "PARTIAL" : "RECEIVED";
    g.overdue = received.length < known.length && g.dueDate < today;
    g.lateCount = g.lines.filter((l) => l.late).length;
    return g;
  });
  result.sort(
    (x, y) =>
      (y.closingMonth ?? y.dueDate.slice(0, 7)).localeCompare(x.closingMonth ?? x.dueDate.slice(0, 7)) ||
      x.companyName.localeCompare(y.companyName, "ja") ||
      x.kind.localeCompare(y.kind),
  );
  return result;
}

/** 入金確認の対象(グループ)。金額が確定しているもの */
export function billingTargetWhere(
  g: { kind: "REGULAR" | "EXTRA" | "ADDITIONAL"; companyId: string; closingMonth?: string | null; dueDate?: string | null },
): { apps: Prisma.ApplicationWhereInput | null; adjustments: Prisma.RewardAdjustmentWhereInput | null } {
  if (g.kind === "ADDITIONAL") {
    return {
      apps: null,
      adjustments: {
        type: "ADDITIONAL",
        status: { not: "CANCELLED" },
        billingDueDate: dateOfYmd(g.dueDate!),
        application: { case: { companyId: g.companyId } },
      },
    };
  }
  return {
    apps: {
      case: { companyId: g.companyId },
      rewardStatus: { in: ["CONFIRMED", "PAID"] },
      rewardAmount: { not: null },
      outcomeDate: outcomeDateInMonth(g.closingMonth!),
      extraBillingDueDate: g.kind === "EXTRA" ? dateOfYmd(g.dueDate!) : null,
    },
    adjustments: null,
  };
}

/** 次の20日(金融機関の休業日なら前営業日)。追加請求・追加報酬の請求の期日の初期値 */
export function nextBillingDueDate(today: string = jstDate()): string {
  const thisMonth = today.slice(0, 7);
  const [y, m] = thisMonth.split("-").map(Number);
  const prevMonth = m === 1 ? `${y - 1}-12` : `${y}-${String(m - 1).padStart(2, "0")}`;
  // 今月の20日(= 前月分の入金期日)を過ぎていれば、来月の20日
  const thisDue = advertiserPaymentDueDate(prevMonth);
  return today <= thisDue ? thisDue : advertiserPaymentDueDate(thisMonth);
}
