import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { Prisma, prisma } from "@nesicle/db";
import { formatInquiryNumber, isValidYmd, jstDate, parseInquiryNumber, PROGRESS_ANSWER_LABEL_JA } from "@nesicle/shared";
import { requireAdmin } from "../../lib/auth.js";
import { toCsv } from "../../lib/csv.js";
import { DuplicateError, resolveDuplicate } from "../../lib/duplicates.js";
import { logEvent } from "../../lib/events.js";
import { notifyReferrer } from "../../lib/lineNotify.js";
import {
  advertiserOutcomeUrl,
  approveOutcome,
  dateOfYmd,
  OutcomeConflictError,
  rejectOutcome,
  requestAdvertiserConfirmation,
  resetOutcome,
  resolveReview,
  setRewardBaseAmount,
  startApprovalDeadline,
  voidOutcome,
  ymdOf,
  type Who,
} from "../../lib/outcome.js";
import { nextBillingDueDate, rewardPaymentDate } from "../../lib/payments.js";
import { ProgressConflictError, ProgressInputError, recordProgressAnswer, setChecksStopped } from "../../lib/progress.js";
import { isPhase1, progressStateLabel, refreshTracking, unansweredDays } from "../../lib/tracking.js";
import { env } from "../../env.js";

const OUTCOME_STATUSES = ["NOT_REPORTED", "AWAITING_ADVERTISER", "APPROVED", "DEEMED_APPROVED", "REJECTED", "VOIDED"] as const;
const VIEWS = ["open", "unanswered", "longPending", "needsReview", "awaiting", "amountPending", "duplicates", "dateMismatch", "hold"] as const;

const querySchema = z.object({
  progressStatus: z.enum(["APPLIED", "INTERVIEWING", "CONTRACTED", "INELIGIBLE"]).optional(),
  rewardStatus: z.enum(["UNCONFIRMED", "CONFIRMED", "PAID"]).optional(),
  caseId: z.string().optional(),
  companyId: z.string().optional(),
  referrerId: z.string().optional(),
  q: z.string().optional(),
  // パートナーの成果報告の有無
  reported: z.enum(["yes", "no"]).optional(),
  // 成果の確認状況
  outcomeStatus: z.enum(OUTCOME_STATUSES).optional(),
  // 成果確認の一覧の絞り込み(未確定・未回答・長期未確定・要確認・確認待ち・報酬金額未確定・重複候補・日付の相違・支払の留保)
  view: z.enum(VIEWS).optional(),
  // 確定済み・未払いなのに成果発生日が未設定のもの(以前の方式で確定した報酬)
  missingOutcomeDate: z.enum(["yes"]).optional(),
  // Used by the admin notification poller: only applications created after this ISO timestamp.
  createdAfter: z.string().datetime().optional(),
});

// 検索欄は申込者名に加え、お問い合わせ番号でも引ける。"OP-000123-2" はその1件、
// "OP-000123" は同じ申込(まとめて申し込んだ全案件)を返す。
// 紹介URLのコード("PT-XXXXXX"、紹介URLの末尾)でも、その紹介URLからの申込を引ける。
function searchWhere(q: string): Prisma.ApplicationWhereInput {
  const byName: Prisma.ApplicationWhereInput = { applicant: { fullName: { contains: q, mode: "insensitive" } } };
  const code = q.trim().match(/(PT-[A-Z0-9]+)[/]?$/i)?.[1];
  if (code) return { OR: [byName, { referralLink: { code: code.toUpperCase() } }] };
  const n = parseInquiryNumber(q);
  if (!n) return byName;
  const byNumber: Prisma.ApplicationWhereInput = {
    applicant: { inquiryNumber: n.base },
    ...(n.seq !== null ? { inquirySeq: n.seq } : {}),
  };
  return { OR: [byName, byNumber] };
}

function viewWhere(view: (typeof VIEWS)[number] | undefined): Prisma.ApplicationWhereInput {
  switch (view) {
    case "open":
    case "unanswered":
      return { outcomeStatus: "NOT_REPORTED", progressStatus: { not: "INELIGIBLE" } };
    case "longPending":
      return { checksStoppedReason: "LONG_UNANSWERED", checksStoppedAt: { not: null } };
    case "needsReview":
      return { needsReview: true };
    case "awaiting":
      return { outcomeStatus: "AWAITING_ADVERTISER" };
    case "amountPending":
      return { rewardStatus: "CONFIRMED", rewardAmount: null };
    case "duplicates":
      return { duplicateStatus: "CANDIDATE" };
    case "dateMismatch":
      return { outcomeDate: { not: null }, referrerOutcomeDate: { not: null } };
    case "hold":
      return { paymentHoldReason: { not: null } };
    default:
      return {};
  }
}

function buildWhere(query: z.infer<typeof querySchema>): Prisma.ApplicationWhereInput {
  return {
    AND: [
      {
        progressStatus: query.progressStatus,
        rewardStatus: query.missingOutcomeDate ? "CONFIRMED" : query.rewardStatus,
        caseId: query.caseId,
        case: query.companyId ? { companyId: query.companyId } : undefined,
        referralLink: query.referrerId ? { referrerId: query.referrerId } : undefined,
        referrerReportedAt: query.reported === "yes" ? { not: null } : query.reported === "no" ? null : undefined,
        outcomeStatus: query.outcomeStatus,
        outcomeDate: query.missingOutcomeDate ? null : undefined,
        createdAt: query.createdAfter ? { gt: new Date(query.createdAfter) } : undefined,
      },
      query.q ? searchWhere(query.q) : {},
      viewWhere(query.view),
    ],
  };
}

const includeForList = {
  applicant: true,
  case: { include: { company: true } },
  referralLink: { include: { referrer: true } },
  adjustments: { orderBy: { createdAt: "asc" } },
  duplicateOf: { include: { applicant: true, referralLink: { include: { referrer: true } } } },
} satisfies Prisma.ApplicationInclude;

type ApplicationForList = Prisma.ApplicationGetPayload<{ include: typeof includeForList }>;

// どの紹介URLからの申込かを管理画面で確認できるよう、紹介URLそのもの(紹介者に発行したURL)を付ける。
// 広告主向けの成果確認ページのURL、進捗の状態・未回答期間・支払予定日なども付ける。
const referralUrl = (code: string) => `${env.publicLiffAppUrl}/r/${code}`;
function withDerived(a: ApplicationForList, now: Date) {
  const today = jstDate(now);
  const { duplicateOf, ...rest } = a;
  const outcomeDate = ymdOf(a.outcomeDate);
  const partnerDate = ymdOf(a.referrerOutcomeDate);
  return {
    ...rest,
    referralLink: { ...a.referralLink, url: referralUrl(a.referralLink.code) },
    advertiserOutcomeUrl: a.advertiserToken ? advertiserOutcomeUrl(a.advertiserToken) : null,
    progressState: progressStateLabel(a),
    unansweredDays: unansweredDays(a, now),
    // パートナーの申告と広告主の成果発生日が異なる(広告主の入力を優先)
    dateMismatch: Boolean(outcomeDate && partnerDate && outcomeDate !== partnerDate),
    paymentDate:
      a.rewardStatus === "CONFIRMED" && !a.payoutRequestId && a.rewardAmount !== null ? rewardPaymentDate(a, today) : null,
    duplicateOf: duplicateOf
      ? {
          id: duplicateOf.id,
          inquiryNumber: formatInquiryNumber(duplicateOf.applicant.inquiryNumber, duplicateOf.inquirySeq),
          applicantName: duplicateOf.applicant.fullName,
          phone: duplicateOf.applicant.phone,
          email: duplicateOf.applicant.email,
          referrerName: duplicateOf.referralLink.referrer.displayName,
          createdAt: duplicateOf.createdAt.toISOString(),
          progressStatus: duplicateOf.progressStatus,
          outcomeStatus: duplicateOf.outcomeStatus,
          duplicateStatus: duplicateOf.duplicateStatus,
        }
      : null,
  };
}

// 未回答: 成果発生前で、進捗確認を送ったあとに双方とも回答していない
function isUnanswered(a: ApplicationForList): boolean {
  if (!isPhase1(a) || a.checkCount === 0 || !a.lastCheckAt) return false;
  const answered = [a.advertiserProgressAt, a.partnerProgressAt].some((t) => t && t > a.lastCheckAt!);
  return !answered;
}

const updateSchema = z.object({
  progressStatus: z.enum(["APPLIED", "INTERVIEWING", "CONTRACTED", "INELIGIBLE"]).optional(),
  rewardStatus: z.enum(["UNCONFIRMED", "CONFIRMED", "PAID"]).optional(),
  rewardAmount: z.coerce.number().int().min(0).nullable().optional(),
  ineligibleReason: z.string().max(500).nullable().optional(),
  internalNotes: z.string().max(2000).optional(),
});

const ymdSchema = (message: string) => z.string().refine(isValidYmd, message);
const baseAmountSchema = z.coerce.number().int("金額は整数で入力してください。").min(0, "金額は0以上で入力してください。");

const approveSchema = z.object({
  outcomeDate: ymdSchema("成果発生日を入力してください。"),
  // 広告主から承認の連絡を受けた日時(省略時は今)
  respondedAt: z.string().datetime({ offset: true }).optional(),
  // 割合報酬の算定対象の金額(省略すると報酬金額未確定)
  baseAmount: baseAmountSchema.nullable().optional(),
});

const rejectSchema = z.object({
  reason: z.string().trim().min(1, "承認しない理由を入力してください。").max(500),
  respondedAt: z.string().datetime({ offset: true }).optional(),
});

const progressSchema = z.object({
  party: z.enum(["ADVERTISER", "PARTNER"]),
  answer: z.enum(["OUTCOME_OCCURRED", "SCHEDULED", "IN_PROGRESS", "CANCELLED", "UNKNOWN"]),
  date: z.string().optional(),
  reason: z.string().trim().max(500).optional(),
  baseAmount: baseAmountSchema.nullable().optional(),
});

const outcomeDateSchema = z.object({ outcomeDate: ymdSchema("成果発生日を入力してください。") });
const reasonSchema = z.object({ reason: z.string().trim().min(1, "理由を入力してください。").max(500) });
const noteSchema = z.object({ note: z.string().trim().max(500).default("") });
const holdSchema = z.object({ reason: z.string().trim().max(500).nullable() });
const checksSchema = z.object({ stop: z.boolean() });
const baseSchema = z.object({ baseAmount: baseAmountSchema });
const duplicateSchema = z.object({ action: z.enum(["CONFIRM", "DISMISS", "PREFER_THIS", "UNDO"]) });
const adjustmentSchema = z.object({
  type: z.enum(["ADDITIONAL", "CLAWBACK"]),
  amount: z.coerce.number().int().min(1, "金額は1円以上で入力してください。"),
  reason: z.string().trim().min(1, "理由を入力してください。").max(500),
  // 追加報酬: 広告主への請求の期日(省略時は次の20日)
  billingDueDate: ymdSchema("請求の期日を入力してください。").optional(),
  // 返還: 次回の支払と相殺する
  offsetPending: z.boolean().default(false),
});
const adjustmentActionSchema = z.object({ action: z.enum(["RETURNED", "OFFSET_ON", "OFFSET_OFF", "CANCEL"]) });

function respondedAtOf(value: string | undefined): Date | "future" {
  const at = value ? new Date(value) : new Date();
  return at.getTime() > Date.now() + 60_000 ? "future" : at;
}

const adminWho = (request: FastifyRequest): Who => ({ actor: "ADMIN", actorName: request.adminName });

export default async function adminApplicationsRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAdmin);

  async function loadForList(id: string) {
    const application = await prisma.application.findUnique({ where: { id }, include: includeForList });
    return application ? withDerived(application, new Date()) : null;
  }

  const notFound = (reply: FastifyReply) => reply.code(404).send({ error: "申込が見つかりません。" });

  function failure(reply: FastifyReply, err: unknown, conflictMessage = "この申込の状態が変わりました。画面を再読み込みしてください。") {
    if (err instanceof ProgressInputError) return reply.code(400).send({ error: err.message });
    if (err instanceof ProgressConflictError || err instanceof DuplicateError) return reply.code(409).send({ error: err.message });
    if (err instanceof OutcomeConflictError) return reply.code(409).send({ error: conflictMessage });
    throw err;
  }

  async function listApplications(query: z.infer<typeof querySchema>) {
    const applications = await prisma.application.findMany({
      where: buildWhere(query),
      include: includeForList,
      orderBy: { createdAt: "desc" },
    });
    const now = new Date();
    let rows = applications;
    if (query.view === "unanswered") rows = rows.filter(isUnanswered);
    if (query.view === "dateMismatch") rows = rows.filter((a) => ymdOf(a.outcomeDate) !== ymdOf(a.referrerOutcomeDate));
    return rows.map((a) => withDerived(a, now));
  }

  app.get("/api/admin/applications", async (request) => {
    return listApplications(querySchema.parse(request.query));
  });

  // 広告主ごとの未確定の件数(成果確認の画面の上部に表示)
  app.get("/api/admin/outcomes/summary", async () => {
    const apps = await prisma.application.findMany({
      where: {
        OR: [
          { outcomeStatus: { in: ["NOT_REPORTED", "AWAITING_ADVERTISER"] }, progressStatus: { not: "INELIGIBLE" } },
          { needsReview: true },
          { rewardStatus: "CONFIRMED", rewardAmount: null },
        ],
      },
      select: {
        outcomeStatus: true,
        progressStatus: true,
        needsReview: true,
        rewardStatus: true,
        rewardAmount: true,
        checksStoppedReason: true,
        duplicateStatus: true,
        case: { select: { company: { select: { id: true, name: true } } } },
      },
    });
    const byCompany = new Map<
      string,
      { companyId: string; companyName: string; open: number; awaiting: number; needsReview: number; longPending: number; amountPending: number; duplicates: number }
    >();
    for (const a of apps) {
      const c = a.case.company;
      const row =
        byCompany.get(c.id) ??
        { companyId: c.id, companyName: c.name, open: 0, awaiting: 0, needsReview: 0, longPending: 0, amountPending: 0, duplicates: 0 };
      if (a.needsReview) row.needsReview++;
      else if (a.rewardStatus === "CONFIRMED" && a.rewardAmount === null) row.amountPending++;
      else if (a.outcomeStatus === "AWAITING_ADVERTISER") row.awaiting++;
      else row.open++;
      if (a.checksStoppedReason === "LONG_UNANSWERED") row.longPending++;
      if (a.duplicateStatus === "CANDIDATE") row.duplicates++;
      byCompany.set(c.id, row);
    }
    return [...byCompany.values()].sort((x, y) => y.open + y.awaiting + y.needsReview - (x.open + x.awaiting + x.needsReview));
  });

  app.get("/api/admin/applications/export.csv", async (request, reply) => {
    const rows = await listApplications(querySchema.parse(request.query));
    const iso = (d: Date | string | null | undefined) => (d ? (typeof d === "string" ? d : d.toISOString()) : "");
    const csv = toCsv(
      [
        "お問い合わせ番号",
        "申込ID",
        "申込者",
        "案件",
        "掲載企業",
        "紹介者",
        "紹介URL",
        "対応状況",
        "成果/報酬状況",
        "報酬額",
        "算定対象の金額",
        "対象外理由",
        "成果の確認状況",
        "進捗の状況",
        "パートナーの回答",
        "パートナーの回答日時",
        "パートナーの実施予定日",
        "広告主の回答",
        "広告主の回答日時",
        "広告主の実施予定日",
        "パートナー報告日時",
        "パートナー申告の成果発生日",
        "広告主の回答経路",
        "承認期限",
        "成果発生日",
        "成果確定日時",
        "進捗確認の送信回数",
        "次回確認予定",
        "自動通知の停止",
        "要確認の理由",
        "重複",
        "支払の留保",
        "支払予定日",
        "広告主からの入金確認日時",
        "申込日",
        "更新日",
      ],
      rows.map((a) => [
        formatInquiryNumber(a.applicant.inquiryNumber, a.inquirySeq),
        a.id,
        a.applicant.fullName,
        a.case.title,
        a.case.company.name,
        a.referralLink.referrer.displayName,
        a.referralLink.url,
        a.progressStatus,
        a.rewardStatus,
        a.rewardAmount ?? "",
        a.rewardBaseAmount ?? "",
        a.ineligibleReason ?? "",
        a.outcomeStatus,
        a.progressState.label,
        a.partnerProgress ? PROGRESS_ANSWER_LABEL_JA[a.partnerProgress] : "",
        iso(a.partnerProgressAt),
        ymdOf(a.partnerScheduledDate) ?? "",
        a.advertiserProgress ? PROGRESS_ANSWER_LABEL_JA[a.advertiserProgress] : "",
        iso(a.advertiserProgressAt),
        ymdOf(a.advertiserScheduledDate) ?? "",
        iso(a.referrerReportedAt),
        ymdOf(a.referrerOutcomeDate) ?? "",
        a.advertiserResponseVia === "page" ? "成果確認ページ" : a.advertiserResponseVia === "admin" ? "運営が記録" : "",
        ymdOf(a.approvalDeadline) ?? "",
        ymdOf(a.outcomeDate) ?? "",
        iso(a.outcomeConfirmedAt),
        a.checkCount,
        iso(a.nextCheckAt),
        a.checksStoppedAt ? (a.checksStoppedReason === "LONG_UNANSWERED" ? "長期未回答で停止" : "運営が停止") : "",
        a.needsReview ? a.needsReviewReason : "",
        a.duplicateStatus ?? "",
        a.paymentHoldReason ?? "",
        a.paymentDate ?? "",
        iso(a.advertiserPaidAt),
        a.createdAt.toISOString(),
        a.updatedAt.toISOString(),
      ]),
    );
    reply.header("Content-Type", "text/csv; charset=utf-8");
    reply.header("Content-Disposition", `attachment; filename="applications.csv"`);
    return csv;
  });

  app.get("/api/admin/applications/:id", async (request, reply) => {
    const { id } = request.params as { id: string };
    const application = await loadForList(id);
    if (!application) return notFound(reply);
    return application;
  });

  // 履歴(報告・回答とその変更、自動通知、運営の操作、金額の変更)。新しい順
  app.get("/api/admin/applications/:id/events", async (request) => {
    const { id } = request.params as { id: string };
    return prisma.applicationEvent.findMany({ where: { applicationId: id }, orderBy: { createdAt: "desc" } });
  });

  app.patch("/api/admin/applications/:id", async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = updateSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "入力内容を確認してください。" });
    }
    const current = await prisma.application.findUnique({ where: { id } });
    if (!current) return notFound(reply);

    const { rewardStatus, ...data } = parsed.data;
    // 報酬の確定は成果の確定(広告主の承認・みなし承認)で、支払済みは毎月の支払の記録で行う
    if (rewardStatus !== undefined && rewardStatus !== current.rewardStatus) {
      return reply.code(400).send({
        error: "報酬状況は、成果の確認(承認・否認)と毎月の支払の記録で変わります。直接は変更できません。",
      });
    }
    if (data.progressStatus === "CONTRACTED" && current.progressStatus !== "CONTRACTED") {
      return reply.code(400).send({ error: "「契約成立」は、成果の承認を記録すると自動で設定されます。" });
    }
    const decided = current.outcomeStatus !== "NOT_REPORTED" && current.outcomeStatus !== "AWAITING_ADVERTISER";
    if (data.progressStatus && data.progressStatus !== current.progressStatus && decided) {
      return reply.code(400).send({ error: "成果の確認が済んだ申込の対応状況は変更できません。先に「確認結果を取り消す」を行ってください。" });
    }
    if (
      data.rewardAmount !== undefined &&
      data.rewardAmount !== current.rewardAmount &&
      (current.rewardStatus === "PAID" || current.payoutRequestId)
    ) {
      return reply.code(400).send({ error: "支払済みの報酬額は変更できません。" });
    }
    if (data.rewardAmount === null && current.rewardStatus === "CONFIRMED" && current.rewardAmount !== null) {
      return reply.code(400).send({ error: "確定済みの報酬は、報酬額を空にできません。" });
    }

    await prisma.application.update({
      where: { id },
      data: {
        ...data,
        // 対象外にしたら、自動のみなし承認・進捗確認は止める
        ...(data.progressStatus === "INELIGIBLE" ? { approvalDeadline: null, nextCheckAt: null } : {}),
      },
    });
    const changes: string[] = [];
    if (data.progressStatus && data.progressStatus !== current.progressStatus) changes.push(`対応状況 ${current.progressStatus} → ${data.progressStatus}`);
    if (data.rewardAmount !== undefined && data.rewardAmount !== current.rewardAmount) {
      changes.push(`報酬額 ${current.rewardAmount ?? "未入力"} → ${data.rewardAmount ?? "未入力"}`);
    }
    if (data.ineligibleReason !== undefined && (data.ineligibleReason ?? null) !== current.ineligibleReason) changes.push("対象外理由を変更");
    if (changes.length) await logEvent(id, { ...adminWho(request), type: "ADMIN", message: changes.join("・") });
    if (data.progressStatus && data.progressStatus !== current.progressStatus) await refreshTracking(id);
    return loadForList(id);
  });

  // ---- 進捗・成果の確認(広告主向け利用規約 第7条第2項) ----

  // 広告主・パートナーの進捗の回答を、運営が代わりに記録する(電話・メールで連絡を受けた場合)
  app.post("/api/admin/applications/:id/progress", async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = progressSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "入力内容を確認してください。" });
    }
    const { party, ...input } = parsed.data;
    try {
      await recordProgressAnswer(id, party, input, adminWho(request));
    } catch (err) {
      return failure(reply, err);
    }
    return loadForList(id);
  });

  // 広告主に成果の確認(パートナーの報告がなければ成果の報告)を依頼するメールを送る
  app.post("/api/admin/applications/:id/outcome/request", async (request, reply) => {
    const { id } = request.params as { id: string };
    const current = await prisma.application.findUnique({ where: { id } });
    if (!current) return notFound(reply);
    if (current.outcomeStatus !== "NOT_REPORTED" && current.outcomeStatus !== "AWAITING_ADVERTISER") {
      return reply.code(409).send({ error: "この申込の成果は、すでに確認済みです。" });
    }
    if (current.progressStatus === "INELIGIBLE") {
      return reply.code(400).send({ error: "対象外の申込には確認を依頼できません。" });
    }
    const result = await requestAdvertiserConfirmation(id, new Date(), adminWho(request));
    return { result, application: await loadForList(id) };
  });

  // 電話等で広告主に確認を依頼したときに、承認期限を設定する(メールを送れない・送っていない場合)
  app.post("/api/admin/applications/:id/outcome/start-deadline", async (request, reply) => {
    const { id } = request.params as { id: string };
    const current = await prisma.application.findUnique({ where: { id } });
    if (!current) return notFound(reply);
    if (!current.referrerReportedAt) {
      return reply.code(400).send({ error: "承認期限を設定できるのは、パートナーから成果報告があった申込だけです。" });
    }
    if (current.progressStatus === "INELIGIBLE") {
      return reply.code(400).send({ error: "対象外の申込には承認期限を設定できません。" });
    }
    if (current.approvalDeadline) {
      return reply.code(409).send({ error: "承認期限はすでに設定されています。" });
    }
    try {
      await startApprovalDeadline(id, new Date(), adminWho(request));
    } catch (err) {
      return failure(reply, err, "この申込の成果は、すでに確認済みです。");
    }
    return loadForList(id);
  });

  // 広告主の承認を記録する(広告主から電話・メール等で連絡を受けた場合)
  app.post("/api/admin/applications/:id/outcome/approve", async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = approveSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "入力内容を確認してください。" });
    }
    const current = await prisma.application.findUnique({ where: { id } });
    if (!current) return notFound(reply);
    if (current.progressStatus === "INELIGIBLE") {
      return reply.code(400).send({ error: "対象外の申込です。承認を記録するには、先に対応状況を対象外以外に変更してください。" });
    }
    const respondedAt = respondedAtOf(parsed.data.respondedAt);
    if (respondedAt === "future") return reply.code(400).send({ error: "連絡を受けた日時に、未来の日時は入力できません。" });
    const { outcomeDate } = parsed.data;
    if (outcomeDate > jstDate()) return reply.code(400).send({ error: "成果発生日に、未来の日付は入力できません。" });
    if (outcomeDate < jstDate(current.createdAt)) {
      return reply.code(400).send({ error: "成果発生日は、申込日以降の日付を入力してください。" });
    }
    try {
      await approveOutcome(id, { outcomeDate, via: "admin", respondedAt, baseAmount: parsed.data.baseAmount ?? null, who: adminWho(request) });
    } catch (err) {
      return failure(reply, err, "この申込の成果は、すでに確認済みです。");
    }
    return loadForList(id);
  });

  // 広告主が承認しなかったことを記録する(運営の記録は、そのまま成果未達・否認で確定する)
  app.post("/api/admin/applications/:id/outcome/reject", async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = rejectSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "入力内容を確認してください。" });
    }
    const current = await prisma.application.findUnique({ where: { id } });
    if (!current) return notFound(reply);
    const respondedAt = respondedAtOf(parsed.data.respondedAt);
    if (respondedAt === "future") return reply.code(400).send({ error: "連絡を受けた日時に、未来の日時は入力できません。" });
    try {
      await rejectOutcome(id, { reason: parsed.data.reason, via: "admin", respondedAt, who: adminWho(request), review: false });
    } catch (err) {
      return failure(reply, err, "この申込の成果は、すでに確認済みです。");
    }
    return loadForList(id);
  });

  // 成果の確定・否認・取消を取り消す(誤って記録したとき)。支払済みは取り消せない。
  app.post("/api/admin/applications/:id/outcome/reset", async (request, reply) => {
    const { id } = request.params as { id: string };
    const current = await prisma.application.findUnique({ where: { id } });
    if (!current) return notFound(reply);
    if ((current.outcomeStatus === "NOT_REPORTED" || current.outcomeStatus === "AWAITING_ADVERTISER") && !current.needsReview) {
      return reply.code(409).send({ error: "取り消す確認結果がありません。" });
    }
    try {
      await resetOutcome(id, adminWho(request));
    } catch (err) {
      return failure(reply, err, "支払済みの報酬は取り消せません。");
    }
    return loadForList(id);
  });

  // 成果を取り消す(規約違反等。パートナー向け利用規約 第7条第6項)。支払済みのものは返還の記録で扱う。
  app.post("/api/admin/applications/:id/outcome/void", async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = reasonSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "入力内容を確認してください。" });
    }
    try {
      await voidOutcome(id, parsed.data.reason, adminWho(request));
    } catch (err) {
      return failure(reply, err, "支払済みの報酬は取り消せません。返還の記録をお使いください。");
    }
    return loadForList(id);
  });

  // 要確認を解除する(否認のまま解除すると成果未達で確定)
  app.post("/api/admin/applications/:id/review/resolve", async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = noteSchema.safeParse(request.body ?? {});
    if (!parsed.success) return reply.code(400).send({ error: "入力内容を確認してください。" });
    try {
      await resolveReview(id, parsed.data.note, adminWho(request));
    } catch (err) {
      return failure(reply, err, "要確認の申込ではありません。");
    }
    return loadForList(id);
  });

  // 自動通知を止める・再開する
  app.post("/api/admin/applications/:id/checks", async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = checksSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "入力内容を確認してください。" });
    if (!(await prisma.application.findUnique({ where: { id }, select: { id: true } }))) return notFound(reply);
    await setChecksStopped(id, parsed.data.stop, adminWho(request));
    return loadForList(id);
  });

  // 確定済みの成果の成果発生日を入力・訂正する(広告主の入力を優先するが、必要に応じて運営が修正)。支払済みは変更できない。
  app.put("/api/admin/applications/:id/outcome-date", async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = outcomeDateSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "入力内容を確認してください。" });
    }
    const current = await prisma.application.findUnique({ where: { id } });
    if (!current) return notFound(reply);
    if (current.rewardStatus !== "CONFIRMED" || current.payoutRequestId) {
      return reply.code(400).send({ error: "成果発生日を変更できるのは、確定済み・未払いの報酬だけです。" });
    }
    const { outcomeDate } = parsed.data;
    if (outcomeDate > jstDate()) return reply.code(400).send({ error: "成果発生日に、未来の日付は入力できません。" });
    if (outcomeDate < jstDate(current.createdAt)) {
      return reply.code(400).send({ error: "成果発生日は、申込日以降の日付を入力してください。" });
    }
    // 締め月が変わると広告主の入金も別の月になるため、入金確認・支払予定日・追加請求は付け直してもらう
    const before = ymdOf(current.outcomeDate);
    const monthChanged = before?.slice(0, 7) !== outcomeDate.slice(0, 7);
    await prisma.application.update({
      where: { id },
      data: {
        outcomeDate: dateOfYmd(outcomeDate),
        ...(monthChanged
          ? { advertiserPaidAt: null, scheduledPaymentDate: null, extraBillingDueDate: null, paymentWaitingNotifiedAt: null }
          : {}),
      },
    });
    await logEvent(id, { ...adminWho(request), type: "ADMIN", message: `成果発生日を ${before ?? "未設定"} → ${outcomeDate} に変更` });
    return loadForList(id);
  });

  // 割合報酬の算定対象の金額を代理入力・訂正する(報酬額を自動で計算)
  app.put("/api/admin/applications/:id/reward-base", async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = baseSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "入力内容を確認してください。" });
    }
    try {
      await setRewardBaseAmount(id, parsed.data.baseAmount, adminWho(request));
    } catch (err) {
      return failure(reply, err, "算定対象の金額を入力できるのは、割合報酬の案件で、成果が確定済み・未払いのものだけです。");
    }
    return loadForList(id);
  });

  // 支払の留保(規約違反の疑い等)。reason が null なら解除
  app.put("/api/admin/applications/:id/hold", async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = holdSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "入力内容を確認してください。" });
    const current = await prisma.application.findUnique({ where: { id } });
    if (!current) return notFound(reply);
    if (current.payoutRequestId) return reply.code(400).send({ error: "支払済みの報酬は留保できません。" });
    const reason = parsed.data.reason || null;
    await prisma.application.update({ where: { id }, data: { paymentHoldReason: reason } });
    await logEvent(id, { ...adminWho(request), type: "ADMIN", message: reason ? `支払を留保(理由: ${reason})` : "支払の留保を解除" });
    return loadForList(id);
  });

  // 追加報酬(後から確定した追加分)・返還(規約違反等)の記録
  app.post("/api/admin/applications/:id/adjustments", async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = adjustmentSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "入力内容を確認してください。" });
    }
    const current = await prisma.application.findUnique({ where: { id }, include: { referralLink: true, case: true } });
    if (!current) return notFound(reply);
    const d = parsed.data;
    if (d.type === "ADDITIONAL" && current.rewardStatus === "UNCONFIRMED") {
      return reply.code(400).send({ error: "追加報酬を記録できるのは、成果が確定した申込だけです。" });
    }
    if (d.type === "CLAWBACK" && current.rewardStatus !== "PAID") {
      return reply.code(400).send({ error: "返還を記録できるのは、支払済みの報酬だけです(未払いのものは成果の取消をお使いください)。" });
    }
    if (d.type === "CLAWBACK") {
      const paid = (current.rewardAmount ?? 0);
      if (d.amount > paid) return reply.code(400).send({ error: `返還額は、支払済みの報酬額(${paid.toLocaleString("ja-JP")}円)以下にしてください。` });
    }
    const billingDueDate = d.type === "ADDITIONAL" ? d.billingDueDate ?? nextBillingDueDate() : null;
    await prisma.rewardAdjustment.create({
      data: {
        applicationId: id,
        type: d.type,
        amount: d.amount,
        reason: d.reason,
        createdBy: request.adminName,
        billingDueDate: billingDueDate ? dateOfYmd(billingDueDate) : null,
        offsetPending: d.type === "CLAWBACK" ? d.offsetPending : false,
      },
    });
    await logEvent(id, {
      ...adminWho(request),
      type: "ADJUSTMENT",
      message:
        d.type === "ADDITIONAL"
          ? `追加報酬を記録(${d.amount.toLocaleString("ja-JP")}円・理由: ${d.reason}・広告主への請求期日 ${billingDueDate})`
          : `返還を記録(${d.amount.toLocaleString("ja-JP")}円・理由: ${d.reason}${d.offsetPending ? "・次回の支払と相殺" : ""})`,
    });
    await notifyReferrer(
      current.referralLink.referrerId,
      d.type === "ADDITIONAL"
        ? `「${current.case.title}」の追加報酬(${d.amount.toLocaleString("ja-JP")}円)が確定しました。広告主からの入金を確認しだい、お支払い予定日をお知らせします。`
        : `「${current.case.title}」について、利用規約に基づき報酬${d.amount.toLocaleString("ja-JP")}円の返還をお願いすることになりました(理由: ${d.reason})。${
            d.offsetPending ? "次回の報酬のお支払いから差し引きます。" : "詳しくは運営からご連絡します。"
          }`,
    );
    return loadForList(id);
  });

  // 追加報酬・返還の操作(返還を受けた・相殺する/しない・取り消し)
  app.post("/api/admin/adjustments/:adjustmentId", async (request, reply) => {
    const { adjustmentId } = request.params as { adjustmentId: string };
    const parsed = adjustmentActionSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "入力内容を確認してください。" });
    const adj = await prisma.rewardAdjustment.findUnique({ where: { id: adjustmentId } });
    if (!adj) return reply.code(404).send({ error: "記録が見つかりません。" });
    if (adj.status !== "OPEN") return reply.code(409).send({ error: "精算済み・取り消し済みの記録は変更できません。" });
    const action = parsed.data.action;
    if ((action === "RETURNED" || action === "OFFSET_ON" || action === "OFFSET_OFF") && adj.type !== "CLAWBACK") {
      return reply.code(400).send({ error: "返還の記録だけの操作です。" });
    }
    const data =
      action === "RETURNED"
        ? { status: "SETTLED" as const, settledVia: "RETURNED", settledAt: new Date() }
        : action === "OFFSET_ON"
          ? { offsetPending: true }
          : action === "OFFSET_OFF"
            ? { offsetPending: false }
            : { status: "CANCELLED" as const };
    await prisma.rewardAdjustment.update({ where: { id: adj.id }, data });
    const label = { RETURNED: "返還を受けた", OFFSET_ON: "次回の支払と相殺する", OFFSET_OFF: "相殺しない", CANCEL: "取り消し" }[action];
    await logEvent(adj.applicationId, {
      ...adminWho(request),
      type: "ADJUSTMENT",
      message: `${adj.type === "ADDITIONAL" ? "追加報酬" : "返還"}(${adj.amount.toLocaleString("ja-JP")}円): ${label}`,
    });
    return loadForList(adj.applicationId);
  });

  // 重複候補の判定・修正
  app.post("/api/admin/applications/:id/duplicate", async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = duplicateSchema.safeParse(request.body);
    if (!parsed.success) return reply.code(400).send({ error: "入力内容を確認してください。" });
    try {
      await resolveDuplicate(id, parsed.data.action, adminWho(request));
    } catch (err) {
      return failure(reply, err);
    }
    return loadForList(id);
  });
}
