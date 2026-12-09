import type { FastifyInstance } from "fastify";
import { prisma } from "@nesicle/db";
import {
  closingMonthOf,
  isAwaitingAdvertiserPayment,
  jstDate,
  type RewardsSummaryDto,
  type ScheduledPaymentDto,
} from "@nesicle/shared";
import { requireAgreedReferrer } from "../lib/auth.js";
import { effectivePayoutMethod, ymdOf } from "../lib/outcome.js";
import { rewardPaymentDate } from "../lib/payments.js";

export default async function rewardsRoutes(app: FastifyInstance) {
  app.get("/api/me/rewards", { preHandler: requireAgreedReferrer }, async (request) => {
    const applications = await prisma.application.findMany({
      where: { referralLink: { referrerId: request.referrerUserId } },
      include: { case: true, adjustments: true },
    });

    let unconfirmedTotal = 0;
    let confirmedTotal = 0;
    let paidTotal = 0;
    let unscheduledTotal = 0;
    let waitingTotal = 0;
    let waitingCount = 0;
    let amountPendingCount = 0;
    // 確定済み・未払いの報酬を、支払予定日ごとにまとめる(同じ日の支払は合算)
    const scheduled = new Map<string, ScheduledPaymentDto>();
    const today = jstDate();
    const addScheduled = (date: string, amount: number, month: string | null) => {
      const entry = scheduled.get(date) ?? { scheduledDate: date, amount: 0, count: 0, closingMonths: [] };
      entry.amount += amount;
      entry.count += 1;
      if (month && !entry.closingMonths.includes(month)) entry.closingMonths.push(month);
      scheduled.set(date, entry);
    };
    const clawbacks: NonNullable<RewardsSummaryDto["clawbacks"]> = [];

    for (const a of applications) {
      if (a.rewardStatus === "CONFIRMED") {
        if (a.rewardAmount === null) {
          // 割合報酬で、報酬額が未確定(広告主からの金額の報告待ち)
          amountPendingCount += 1;
        } else {
          const amount = a.rewardAmount;
          confirmedTotal += amount;
          const outcomeDate = ymdOf(a.outcomeDate);
          if (a.payoutRequestId) {
            // 以前の振込申請に含まれているもの(申請中)は、その申請で支払う
          } else if (!outcomeDate || a.paymentHoldReason || a.needsReview) {
            unscheduledTotal += amount;
          } else {
            const date = rewardPaymentDate(a, today);
            if (date) addScheduled(date, amount, closingMonthOf(outcomeDate));
            else if (
              isAwaitingAdvertiserPayment(
                { outcomeDate, advertiserPaid: a.advertiserPaidAt !== null, extraBillingDueDate: ymdOf(a.extraBillingDueDate) },
                today,
              )
            ) {
              waitingTotal += amount;
              waitingCount += 1;
            } else unscheduledTotal += amount;
          }
        }
      } else if (a.rewardStatus === "PAID") {
        paidTotal += a.rewardAmount ?? 0;
      } else if (
        (a.progressStatus === "APPLIED" || a.progressStatus === "INTERVIEWING") &&
        a.case.rewardType !== "PERCENTAGE"
      ) {
        // 割合報酬の案件は金額が決まっていないため、未確定の合計には含めない
        unconfirmedTotal += a.case.rewardAmount;
      }

      for (const x of a.adjustments) {
        if (x.status === "CANCELLED") continue;
        if (x.type === "ADDITIONAL") {
          if (x.status === "SETTLED") paidTotal += x.amount;
          else {
            confirmedTotal += x.amount;
            const date = ymdOf(x.scheduledPaymentDate);
            if (date) addScheduled(date, x.amount, null);
            else {
              waitingTotal += x.amount;
              waitingCount += 1;
            }
          }
        } else {
          clawbacks.push({ amount: x.amount, reason: x.reason, status: x.status });
        }
      }
    }

    const profile = await prisma.referrerProfile.findUnique({
      where: { userId: request.referrerUserId },
      include: { bankAccount: true },
    });

    const summary: RewardsSummaryDto = {
      unconfirmedTotal,
      confirmedTotal,
      paidTotal,
      lifetimeTotal: confirmedTotal + paidTotal,
      hasBankAccount: Boolean(profile?.bankAccount),
      payoutMethod: effectivePayoutMethod(profile),
      scheduledPayments: [...scheduled.values()]
        .map((s) => ({ ...s, closingMonths: s.closingMonths.sort() }))
        .sort((x, y) => x.scheduledDate.localeCompare(y.scheduledDate)),
      unscheduledTotal,
      waitingTotal,
      waitingCount,
      amountPendingCount,
      clawbacks: clawbacks.filter((c) => c.status === "OPEN"),
    };
    return summary;
  });
}
