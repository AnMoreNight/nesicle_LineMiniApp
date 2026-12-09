import type { FastifyInstance } from "fastify";
import { prisma } from "@nesicle/db";
import { requireAdmin } from "../../lib/auth.js";

export default async function adminStatsRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAdmin);

  app.get("/api/admin/stats", async () => {
    const startOfMonth = new Date();
    startOfMonth.setDate(1);
    startOfMonth.setHours(0, 0, 0, 0);

    const [
      referrerCount,
      publishedCaseCount,
      applicationsThisMonth,
      confirmedApplications,
      paidApplications,
      awaitingAdvertiserCount,
      needsReviewCount,
      longPendingCount,
      duplicateCandidateCount,
      amountPendingCount,
    ] = await Promise.all([
      prisma.user.count(),
      prisma.case.count({ where: { status: "PUBLISHED" } }),
      prisma.application.count({ where: { createdAt: { gte: startOfMonth } } }),
      prisma.application.findMany({ where: { rewardStatus: "CONFIRMED" }, select: { rewardAmount: true } }),
      prisma.application.findMany({
        where: { rewardStatus: "PAID", updatedAt: { gte: startOfMonth } },
        select: { rewardAmount: true },
      }),
      // パートナーから成果報告があり、広告主の承認を待っているもの
      prisma.application.count({ where: { outcomeStatus: "AWAITING_ADVERTISER", progressStatus: { not: "INELIGIBLE" } } }),
      // 報告が食い違う等で、運営の確認が必要なもの
      prisma.application.count({ where: { needsReview: true } }),
      // 回答がないまま自動通知を止めたもの(長期未確定)
      prisma.application.count({ where: { checksStoppedReason: "LONG_UNANSWERED", checksStoppedAt: { not: null } } }),
      prisma.application.count({ where: { duplicateStatus: "CANDIDATE" } }),
      // 割合報酬で、報酬金額が未確定のもの
      prisma.application.count({ where: { rewardStatus: "CONFIRMED", rewardAmount: null } }),
    ]);

    return {
      referrerCount,
      publishedCaseCount,
      applicationsThisMonth,
      pendingPayoutTotal: confirmedApplications.reduce((sum, a) => sum + (a.rewardAmount ?? 0), 0),
      paidThisMonthTotal: paidApplications.reduce((sum, a) => sum + (a.rewardAmount ?? 0), 0),
      awaitingAdvertiserCount,
      needsReviewCount,
      longPendingCount,
      duplicateCandidateCount,
      amountPendingCount,
    };
  });
}
