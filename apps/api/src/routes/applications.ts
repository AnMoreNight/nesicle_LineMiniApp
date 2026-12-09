import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { prisma, type Prisma } from "@nesicle/db";
import { isAwaitingAdvertiserPayment, jstDate, type ReferrerApplicationDto } from "@nesicle/shared";
import { requireAgreedReferrer } from "../lib/auth.js";
import { OutcomeConflictError, ymdOf } from "../lib/outcome.js";
import { rewardPaymentDate } from "../lib/payments.js";
import { ProgressConflictError, ProgressInputError, recordProgressAnswer } from "../lib/progress.js";
import { allowedAnswers, isAmountPending, needsPartnerAnswer } from "../lib/tracking.js";

const include = {
  applicant: true,
  case: true,
  adjustments: true,
} satisfies Prisma.ApplicationInclude;

type PartnerApplication = Prisma.ApplicationGetPayload<{ include: typeof include }>;

function toDto(a: PartnerApplication, today: string, now: Date): ReferrerApplicationDto {
  const outcomeDate = ymdOf(a.outcomeDate);
  const unpaidConfirmed = a.rewardStatus === "CONFIRMED" && !a.payoutRequestId && a.rewardAmount !== null && outcomeDate !== null;
  return {
    id: a.id,
    applicantName: a.applicant.fullName,
    caseTitle: a.case.title,
    progressStatus: a.progressStatus,
    rewardStatus: a.rewardStatus,
    rewardAmount: a.rewardAmount,
    referredAt: a.createdAt.toISOString(),
    updatedAt: a.updatedAt.toISOString(),
    // 運営の確認中は、確定するまで理由を出さない
    ineligibleReason: a.needsReview ? null : a.ineligibleReason,
    referrerReportedAt: a.referrerReportedAt?.toISOString() ?? null,
    referrerOutcomeDate: ymdOf(a.referrerOutcomeDate),
    outcomeStatus: a.outcomeStatus,
    outcomeDate,
    approvalDeadline: a.outcomeStatus === "AWAITING_ADVERTISER" ? ymdOf(a.approvalDeadline) : null,
    scheduledPaymentDate: unpaidConfirmed && !a.paymentHoldReason && !a.needsReview ? rewardPaymentDate(a, today) : null,
    paymentWaiting:
      unpaidConfirmed &&
      !a.scheduledPaymentDate &&
      isAwaitingAdvertiserPayment(
        { outcomeDate: outcomeDate!, advertiserPaid: a.advertiserPaidAt !== null, extraBillingDueDate: ymdOf(a.extraBillingDueDate) },
        today,
      ),
    partnerProgress: a.partnerProgress,
    partnerProgressAt: a.partnerProgressAt?.toISOString() ?? null,
    partnerScheduledDate: ymdOf(a.partnerScheduledDate),
    partnerReason: a.partnerReason,
    advertiserProgress: a.advertiserProgress === "OUTCOME_OCCURRED" || a.advertiserProgress === "CANCELLED" ? null : a.advertiserProgress,
    advertiserScheduledDate: a.advertiserProgress === "SCHEDULED" ? ymdOf(a.advertiserScheduledDate) : null,
    needsPartnerAnswer: needsPartnerAnswer(a, now),
    allowedAnswers: allowedAnswers(a, "PARTNER"),
    underReview: a.needsReview || a.duplicateStatus === "CANDIDATE",
    rewardType: a.case.rewardType,
    rewardAmountPending: isAmountPending(a),
    additionalRewards: a.adjustments
      .filter((x) => x.type === "ADDITIONAL" && x.status !== "CANCELLED")
      .map((x) => ({ amount: x.amount, reason: x.reason, paid: x.status === "SETTLED" })),
  };
}

const progressSchema = z.object({
  answer: z.enum(["OUTCOME_OCCURRED", "SCHEDULED", "IN_PROGRESS", "CANCELLED", "UNKNOWN"]),
  date: z.string().optional(),
  reason: z.string().max(500, "理由は500文字以内で入力してください。").optional(),
});

// 以前の画面の「成果を報告する」(成果発生日を省くと報告した日)
const reportSchema = z.object({ outcomeDate: z.string().optional() });

async function ownApplication(id: string, userId: string) {
  const a = await prisma.application.findUnique({ where: { id }, include: { referralLink: true } });
  return a && a.referralLink.referrerId === userId ? a : null;
}

function progressError(reply: FastifyReply, err: unknown) {
  if (err instanceof ProgressInputError) return reply.code(400).send({ error: err.message });
  if (err instanceof ProgressConflictError || err instanceof OutcomeConflictError) {
    return reply.code(409).send({ error: err.message || "状況が変わりました。画面を再読み込みしてください。" });
  }
  throw err;
}

export default async function applicationsRoutes(app: FastifyInstance) {
  app.get("/api/me/applications", { preHandler: requireAgreedReferrer }, async (request) => {
    const applications = await prisma.application.findMany({
      where: { referralLink: { referrerId: request.referrerUserId } },
      include,
      orderBy: { createdAt: "desc" },
    });
    const now = new Date();
    const today = jstDate(now);
    return applications.map((a) => toDto(a, today, now));
  });

  // 進捗の回答(任意)。成果発生済み・実施予定日確定・日程調整中/進行中・キャンセル/成果条件未達・分からない。
  // 回答後も変更できる。成果は、広告主の承認、または承認期限までに回答がない場合のみなし承認で確定する。
  app.post("/api/me/applications/:id/progress", { preHandler: requireAgreedReferrer }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = progressSchema.safeParse(request.body ?? {});
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "入力内容を確認してください。" });
    }
    if (!(await ownApplication(id, request.referrerUserId))) return reply.code(404).send({ error: "申込が見つかりません。" });
    try {
      const result = await recordProgressAnswer(id, "PARTNER", parsed.data, { actor: "PARTNER" });
      return { ok: true, ...result };
    } catch (err) {
      return progressError(reply, err);
    }
  });

  app.post("/api/me/applications/:id/report", { preHandler: requireAgreedReferrer }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = reportSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send({ error: "入力内容を確認してください。" });
    const own = await ownApplication(id, request.referrerUserId);
    if (!own) return reply.code(404).send({ error: "申込が見つかりません。" });
    if (own.referrerReportedAt) return reply.code(409).send({ error: "すでに成果を報告済みです。" });
    try {
      await recordProgressAnswer(
        id,
        "PARTNER",
        { answer: "OUTCOME_OCCURRED", date: parsed.data.outcomeDate ?? jstDate() },
        { actor: "PARTNER" },
      );
      return { ok: true };
    } catch (err) {
      return progressError(reply, err);
    }
  });
}
