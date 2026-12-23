import type { FastifyInstance } from "fastify";
import { prisma } from "@nesicle/db";
import type { WithdrawalStatusDto } from "@nesicle/shared";
import { requireReferrer } from "../lib/auth.js";
import { env } from "../env.js";
import { REFERRER_COOKIE, clearCookieOptions } from "../lib/jwt.js";

/**
 * 退会(パートナー向け利用規約 第13条第3項)。未確定の成果・未払いの報酬・未返還の報酬がある間は退会できない。
 * 退会すると、プロフィール・受取先・同意の記録を消し、紹介URLは使えなくなる(支払の記録・申込の記録は残す)。
 * もう一度LINEでログインすると、利用規約への同意から再登録になる。
 */
async function withdrawalStatus(userId: string): Promise<WithdrawalStatusDto> {
  const apps = await prisma.application.findMany({
    where: { referralLink: { referrerId: userId } },
    select: {
      outcomeStatus: true,
      progressStatus: true,
      rewardStatus: true,
      needsReview: true,
      duplicateStatus: true,
      adjustments: { select: { type: true, status: true } },
    },
  });
  // 未確定の成果: 成果が確定・否認・取消されておらず、対象外でもない申込(要確認・重複候補を含む)
  const unconfirmed = apps.filter(
    (a) =>
      a.needsReview ||
      a.duplicateStatus === "CANDIDATE" ||
      (a.progressStatus !== "INELIGIBLE" && (a.outcomeStatus === "NOT_REPORTED" || a.outcomeStatus === "AWAITING_ADVERTISER")),
  ).length;
  const unpaid =
    apps.filter((a) => a.rewardStatus === "CONFIRMED").length +
    apps.flatMap((a) => a.adjustments).filter((x) => x.type === "ADDITIONAL" && x.status === "OPEN").length;
  const clawbacks = apps.flatMap((a) => a.adjustments).filter((x) => x.type === "CLAWBACK" && x.status === "OPEN").length;
  const blockers: WithdrawalStatusDto["blockers"] = [];
  if (unconfirmed) blockers.push({ kind: "UNCONFIRMED_OUTCOMES", count: unconfirmed });
  if (unpaid) blockers.push({ kind: "UNPAID_REWARDS", count: unpaid });
  if (clawbacks) blockers.push({ kind: "OPEN_CLAWBACKS", count: clawbacks });
  return { canWithdraw: blockers.length === 0, blockers };
}

export default async function withdrawalRoutes(app: FastifyInstance) {
  app.get("/api/me/withdrawal", { preHandler: requireReferrer }, async (request) => {
    return withdrawalStatus(request.referrerUserId);
  });

  app.post("/api/me/withdraw", { preHandler: requireReferrer }, async (request, reply) => {
    const status = await withdrawalStatus(request.referrerUserId);
    if (!status.canWithdraw) {
      return reply.code(409).send({ error: "未確定の成果や未払いの報酬があるため、現在は退会できません。", status });
    }
    const userId = request.referrerUserId;
    const profile = await prisma.referrerProfile.findUnique({ where: { userId } });
    await prisma.$transaction([
      prisma.user.update({ where: { id: userId }, data: { withdrawnAt: new Date() } }),
      ...(profile
        ? [
            prisma.bankAccount.deleteMany({ where: { referrerProfileId: profile.id } }),
            prisma.referrerProfile.update({
              where: { id: profile.id },
              data: { fullName: "", phone: "", email: "", postalCode: "", address: "", payoutMethod: null, giftEmail: "" },
            }),
          ]
        : []),
      prisma.referralSelection.deleteMany({ where: { userId } }),
      prisma.consentRecord.deleteMany({ where: { subjectType: "REFERRER", subjectId: userId } }),
    ]);
    reply.clearCookie(REFERRER_COOKIE, clearCookieOptions(env.crossSiteCookies));
    return { ok: true };
  });
}
