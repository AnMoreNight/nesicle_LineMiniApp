import type { FastifyInstance, FastifyReply } from "fastify";
import { z } from "zod";
import { prisma } from "@nesicle/db";
import { formatInquiryNumber, jstDate, type AdvertiserOutcomeDto } from "@nesicle/shared";
import { OutcomeConflictError, runDeemedApprovals, setRewardBaseAmount, ymdOf } from "../lib/outcome.js";
import { ProgressConflictError, ProgressInputError, recordProgressAnswer } from "../lib/progress.js";
import { allowedAnswers, isAmountPending, phase1State } from "../lib/tracking.js";

/**
 * 広告主向けの成果確認ページ(ログインなし)。進捗確認・成果確認のメールのリンク(推測できない文字列入り)から開く。
 * - 成果の報告前: 進捗(成果発生済み・実施予定日確定・日程調整中/進行中・キャンセル/成果条件未達)を回答。変更もできる
 * - パートナーから成果報告があったとき: 成果を承認する(成果発生日を入力)か、承認しない(理由を入力)
 * - 割合報酬で、成果は確定したが金額が未報告のとき: 算定対象の金額を入力
 * 広告主向け利用規約 第7条第2項・第3項。
 */

const baseAmountSchema = z.coerce
  .number({ invalid_type_error: "金額を数字で入力してください。" })
  .int("金額は整数で入力してください。")
  .min(0, "金額は0以上で入力してください。")
  .max(10_000_000_000, "金額が大きすぎます。");

const progressSchema = z.object({
  answer: z.enum(["OUTCOME_OCCURRED", "SCHEDULED", "IN_PROGRESS", "CANCELLED"]),
  date: z.string().optional(),
  reason: z.string().trim().max(500, "理由は500文字以内で入力してください。").optional(),
  baseAmount: baseAmountSchema.optional(),
});

// 以前の画面との互換(承認する・承認しない)
const approveSchema = z.object({ outcomeDate: z.string(), baseAmount: baseAmountSchema.optional() });
const rejectSchema = z.object({ reason: z.string().trim().min(1, "承認しない理由を入力してください。").max(500) });
const amountSchema = z.object({ baseAmount: baseAmountSchema });

async function findByToken(token: string) {
  if (!/^[A-Za-z0-9_-]{20,64}$/.test(token)) return null;
  return prisma.application.findUnique({
    where: { advertiserToken: token },
    include: { applicant: true, case: { include: { company: true } } },
  });
}

type Found = NonNullable<Awaited<ReturnType<typeof findByToken>>>;

function toDto(a: Found): AdvertiserOutcomeDto {
  const finalOrReview = a.needsReview || a.duplicateStatus === "CANDIDATE";
  return {
    inquiryNumber: formatInquiryNumber(a.applicant.inquiryNumber, a.inquirySeq),
    caseTitle: a.case.title,
    companyName: a.case.company.name,
    applicantName: a.applicant.fullName,
    appliedOn: jstDate(a.createdAt),
    outcomeStatus: a.outcomeStatus,
    ineligible: a.progressStatus === "INELIGIBLE" && a.outcomeStatus !== "REJECTED",
    approvalDays: a.case.approvalDays,
    referrerReportedAt: a.referrerReportedAt?.toISOString() ?? null,
    referrerOutcomeDate: ymdOf(a.referrerOutcomeDate),
    approvalDeadline: ymdOf(a.approvalDeadline),
    outcomeDate: ymdOf(a.outcomeDate),
    respondedAt: a.advertiserRespondedAt?.toISOString() ?? null,
    rejectReason: a.outcomeStatus === "REJECTED" ? a.ineligibleReason : null,
    minOutcomeDate: jstDate(a.createdAt),
    maxOutcomeDate: jstDate(),
    advertiserProgress: a.advertiserProgress,
    advertiserScheduledDate: ymdOf(a.advertiserScheduledDate),
    advertiserReason: a.advertiserReason,
    partnerCancelled: a.outcomeStatus === "NOT_REPORTED" && !finalOrReview && phase1State(a).kind === "PARTNER_CANCELLED",
    partnerReason: a.partnerProgress === "CANCELLED" ? a.partnerReason : "",
    allowedAnswers: allowedAnswers(a, "ADVERTISER"),
    underReview: finalOrReview,
    rewardType: a.case.rewardType,
    rewardRateBp: a.case.rewardType === "PERCENTAGE" ? (a.rewardRateBpApplied ?? a.case.rewardRateBp) : null,
    rewardBaseLabel: a.case.rewardBaseLabel,
    rewardBaseTaxMode: a.case.rewardBaseTaxMode,
    rewardBaseAmount: a.rewardBaseAmount,
    rewardAmount: a.rewardAmount,
    amountPending: isAmountPending(a) && !a.needsReview,
  };
}

const notFound = (reply: FastifyReply) =>
  reply.code(404).send({ error: "このページは見つかりません。メールに記載のURLをご確認ください。" });

// 承認期限が過ぎていれば、みなし承認を反映した最新の状態にする
async function refreshDeemed(a: Found, token: string): Promise<Found> {
  if (a.outcomeStatus !== "AWAITING_ADVERTISER") return a;
  const changed = await runDeemedApprovals(new Date(), a.id);
  return changed > 0 ? (await findByToken(token))! : a;
}

function answerError(reply: FastifyReply, err: unknown) {
  if (err instanceof ProgressInputError) return reply.code(400).send({ error: err.message });
  if (err instanceof ProgressConflictError || err instanceof OutcomeConflictError) {
    return reply.code(409).send({ error: "この成果は、すでに回答済みまたは確定済みです。最新の状態を表示します。" });
  }
  throw err;
}

export default async function advertiserOutcomeRoutes(app: FastifyInstance) {
  app.get("/api/advertiser/outcomes/:token", async (request, reply) => {
    const { token } = request.params as { token: string };
    const found = await findByToken(token);
    if (!found) return notFound(reply);
    return toDto(await refreshDeemed(found, token));
  });

  async function answer(token: string, reply: FastifyReply, input: z.infer<typeof progressSchema>) {
    const found = await findByToken(token);
    if (!found) return notFound(reply);
    const a = await refreshDeemed(found, token);
    try {
      await recordProgressAnswer(a.id, "ADVERTISER", input, { actor: "ADVERTISER" });
    } catch (err) {
      return answerError(reply, err);
    }
    return toDto((await findByToken(token))!);
  }

  app.post("/api/advertiser/outcomes/:token/progress", async (request, reply) => {
    const { token } = request.params as { token: string };
    const parsed = progressSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "入力内容を確認してください。" });
    }
    return answer(token, reply, parsed.data);
  });

  app.post("/api/advertiser/outcomes/:token/approve", async (request, reply) => {
    const { token } = request.params as { token: string };
    const parsed = approveSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "入力内容を確認してください。" });
    }
    return answer(token, reply, { answer: "OUTCOME_OCCURRED", date: parsed.data.outcomeDate, baseAmount: parsed.data.baseAmount });
  });

  app.post("/api/advertiser/outcomes/:token/reject", async (request, reply) => {
    const { token } = request.params as { token: string };
    const parsed = rejectSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "入力内容を確認してください。" });
    }
    return answer(token, reply, { answer: "CANCELLED", reason: parsed.data.reason });
  });

  // 割合報酬の算定対象の金額(成果の確定後、金額が未報告のとき)
  app.post("/api/advertiser/outcomes/:token/amount", async (request, reply) => {
    const { token } = request.params as { token: string };
    const parsed = amountSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "入力内容を確認してください。" });
    }
    const found = await findByToken(token);
    if (!found) return notFound(reply);
    if (!isAmountPending(found) || found.needsReview) {
      return reply.code(409).send({ error: "金額はすでに報告済みです。変更が必要な場合はOPTASまでお問い合わせください。" });
    }
    try {
      await setRewardBaseAmount(found.id, parsed.data.baseAmount, { actor: "ADVERTISER" });
    } catch (err) {
      return answerError(reply, err);
    }
    return toDto((await findByToken(token))!);
  });
}
