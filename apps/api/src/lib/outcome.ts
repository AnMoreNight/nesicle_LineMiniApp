import { randomBytes } from "node:crypto";
import { Prisma, prisma, type Case } from "@nesicle/db";
import {
  addDays,
  advertiserPaymentDueDate,
  approvalDeadlineFrom,
  BASE_TAX_MODE_LABEL_JA,
  closingMonthOf,
  effectivePartnerPaymentDate,
  formatInquiryNumber,
  formatMonthJa,
  formatYmdJa,
  jstAt,
  jstDate,
  jstStartOfDay,
  percentageReward,
} from "@nesicle/shared";
import { env } from "../env.js";
import { buildDeemedApprovalEmail, buildOutcomeRequestEmail } from "./advertiserEmail.js";
import { logEvent, type EventActor } from "./events.js";
import { notifyReferrer } from "./lineNotify.js";
import { sendEmail } from "./mailer.js";
import { CHECK_HOUR, refreshTracking } from "./tracking.js";

/**
 * 成果の確定(広告主向け利用規約 第7条第2項)。
 *
 * - 広告主が成果を報告・承認する(メールのリンクから開く成果確認ページ、または運営が代わりに記録)
 * - パートナーの成果報告は任意。報告があると広告主に確認を依頼するメールを送り、承認期限を設ける
 * - 承認期限までに承認・否認がなければ、みなし承認として確定する(runDeemedApprovals)
 * - 広告主とパートナーの報告が食い違うときは自動では確定せず、要確認(needsReview)として運営が判断する
 *
 * 承認期限は「成果発生日から N 日(案件の approvalDays、原則3日)」。パートナーの報告が遅れた場合でも
 * 広告主が報告を受けてから N 日は回答できるよう、広告主に知らせた日から数える。承認期限(=自動のみなし承認)
 * は、広告主に実際に知らせたとき(確認依頼メールを送れた・運営が電話等で依頼して期限を設定した)だけ設ける。
 */

// DATE 型の列は UTC 0時の Date で読み書きする
export const ymdOf = (d: Date | null | undefined): string | null => (d ? d.toISOString().slice(0, 10) : null);
export const dateOfYmd = (ymd: string): Date => new Date(`${ymd}T00:00:00.000Z`);

export const advertiserOutcomeUrl = (token: string) => `${env.publicLiffAppUrl}/outcome/${token}`;

export const outcomeInclude = {
  applicant: true,
  case: { include: { company: true } },
  referralLink: true,
} satisfies Prisma.ApplicationInclude;

export type ApplicationForOutcome = Prisma.ApplicationGetPayload<{ include: typeof outcomeInclude }>;

export class OutcomeConflictError extends Error {}

/** 操作した人(履歴に残す) */
export interface Who {
  actor: EventActor;
  actorName?: string;
}
export const SYSTEM: Who = { actor: "SYSTEM" };

export async function loadApplication(id: string): Promise<ApplicationForOutcome | null> {
  return prisma.application.findUnique({ where: { id }, include: outcomeInclude });
}

export async function ensureToken(a: { id: string; advertiserToken: string | null }): Promise<string> {
  if (a.advertiserToken) return a.advertiserToken;
  const token = randomBytes(24).toString("base64url");
  // 並行して別の処理が先に付けていれば、そちらを使う
  await prisma.application.updateMany({ where: { id: a.id, advertiserToken: null }, data: { advertiserToken: token } });
  const fresh = await prisma.application.findUniqueOrThrow({ where: { id: a.id }, select: { advertiserToken: true } });
  return fresh.advertiserToken!;
}

/** 割合報酬の算定対象の説明(例: "仲介手数料(税別)")。固定金額の案件は null */
export function rewardBaseText(c: Pick<Case, "rewardType" | "rewardBaseLabel" | "rewardBaseTaxMode">): string | null {
  if (c.rewardType !== "PERCENTAGE") return null;
  const label = c.rewardBaseLabel.trim() || "算定対象の金額";
  return c.rewardBaseTaxMode ? `${label}(${BASE_TAX_MODE_LABEL_JA[c.rewardBaseTaxMode]})` : label;
}

export const inquiryNumberOf = (a: ApplicationForOutcome) => formatInquiryNumber(a.applicant.inquiryNumber, a.inquirySeq);

export type NotifyResult =
  | { sent: true }
  | { sent: false; reason: "NO_COMPANY_EMAIL" | "MAIL_NOT_CONFIGURED" | "SEND_FAILED" };

const notSentLabel: Record<string, string> = {
  NO_COMPANY_EMAIL: "掲載企業の担当者メールが未登録",
  MAIL_NOT_CONFIGURED: "メール送信が未設定",
  SEND_FAILED: "送信失敗",
};
export const emailResultLabel = (r: NotifyResult) => (r.sent ? "メール送信済み" : `メール未送信(${notSentLabel[r.reason]})`);

export function mailFailure(to: string, sent: boolean): NotifyResult {
  if (sent) return { sent: true };
  if (!to) return { sent: false, reason: "NO_COMPANY_EMAIL" };
  return { sent: false, reason: env.mailFrom ? "SEND_FAILED" : "MAIL_NOT_CONFIGURED" };
}

/**
 * 広告主に成果の確認(パートナーの報告がなければ成果の報告)を依頼するメールを送る。パートナーの報告があれば
 * 「広告主の確認待ち」にし、メールを送れたら(まだなければ)承認期限を設ける。送れなかった場合は期限を設けず、
 * 管理画面に表示して運営が連絡できるようにする(電話等で依頼したら startApprovalDeadline で期限を設定する)。
 */
export async function requestAdvertiserConfirmation(
  applicationId: string,
  now: Date = new Date(),
  who: Who = SYSTEM,
): Promise<NotifyResult> {
  const a = await loadApplication(applicationId);
  if (!a) throw new Error(`application not found: ${applicationId}`);
  const token = await ensureToken(a);

  const partnerReported = a.referrerReportedAt !== null;
  const open = a.outcomeStatus === "NOT_REPORTED" || a.outcomeStatus === "AWAITING_ADVERTISER";
  if (partnerReported && a.outcomeStatus === "NOT_REPORTED") {
    await prisma.application.updateMany({
      where: { id: a.id, outcomeStatus: "NOT_REPORTED" },
      data: { outcomeStatus: "AWAITING_ADVERTISER", nextCheckAt: null },
    });
  }
  // メールに書く期限。すでに期限があればそのまま(依頼し直しても延ばさない)。
  const existingDeadline = ymdOf(a.approvalDeadline);
  const deadline = partnerReported && open ? existingDeadline ?? approvalDeadlineFrom(jstDate(now), a.case.approvalDays) : null;

  const to = a.case.company.contactEmail.trim();
  let result: NotifyResult;
  if (!to) {
    result = { sent: false, reason: "NO_COMPANY_EMAIL" };
  } else {
    const email = buildOutcomeRequestEmail({
      companyName: a.case.company.name,
      contactName: a.case.company.contactName,
      inquiryNumber: inquiryNumberOf(a),
      caseTitle: a.case.title,
      applicantName: a.applicant.fullName,
      appliedOn: jstDate(a.createdAt),
      partnerReported,
      referrerOutcomeDate: ymdOf(a.referrerOutcomeDate),
      approvalDeadline: deadline,
      approvalDays: a.case.approvalDays,
      url: advertiserOutcomeUrl(token),
      rewardBaseText: rewardBaseText(a.case),
    });
    // 送信設定(MAIL_FROM)がない環境では送らずにログだけ残る
    result = mailFailure(to, await sendEmail(to, email.subject, email.text));
  }
  if (result.sent) {
    await prisma.application.update({ where: { id: a.id }, data: { advertiserNotifiedAt: now } });
    // 知らせることができたので、承認期限を設ける(まだなければ)
    if (deadline && !existingDeadline) {
      await prisma.application.updateMany({
        where: { id: a.id, outcomeStatus: "AWAITING_ADVERTISER", approvalDeadline: null },
        data: { approvalDeadline: dateOfYmd(deadline) },
      });
    }
  }
  await logEvent(a.id, {
    ...who,
    type: "NOTIFICATION",
    message: `${partnerReported ? "成果の確認" : "成果の報告"}を広告主に依頼(${emailResultLabel(result)})${
      result.sent && deadline && !existingDeadline ? `。承認期限 ${formatYmdJa(deadline)}` : ""
    }`,
    data: { kind: partnerReported ? "OUTCOME_CONFIRMATION" : "OUTCOME_REPORT_REQUEST", email: result.sent, to },
  });
  return result;
}

/**
 * 運営が電話等で広告主に確認を依頼したときに、承認期限を設定する(この日までに回答がなければみなし承認)。
 * パートナーの成果報告があり、まだ期限がない「広告主の確認待ち」だけ。設定した期限を返す。
 */
export async function startApprovalDeadline(applicationId: string, now: Date = new Date(), who: Who = SYSTEM): Promise<string> {
  const a = await loadApplication(applicationId);
  if (!a) throw new Error(`application not found: ${applicationId}`);
  const deadline = approvalDeadlineFrom(jstDate(now), a.case.approvalDays);
  const { count } = await prisma.application.updateMany({
    where: {
      id: a.id,
      referrerReportedAt: { not: null },
      outcomeStatus: { in: ["NOT_REPORTED", "AWAITING_ADVERTISER"] },
      approvalDeadline: null,
      progressStatus: { not: "INELIGIBLE" },
    },
    data: { outcomeStatus: "AWAITING_ADVERTISER", approvalDeadline: dateOfYmd(deadline), nextCheckAt: null },
  });
  if (count === 0) throw new OutcomeConflictError();
  await logEvent(a.id, { ...who, type: "ADMIN", message: `電話等で広告主に確認を依頼。承認期限 ${formatYmdJa(deadline)}` });
  return deadline;
}

// まだ確定・否認していない状態(ここからだけ承認・否認・みなし承認できる)
const CONFIRMABLE = { in: ["NOT_REPORTED", "AWAITING_ADVERTISER"] } satisfies Prisma.ApplicationWhereInput["outcomeStatus"];
// 重複候補・重複と判定された申込は、運営の判断なしには確定しない
const NOT_DUPLICATE: Prisma.ApplicationWhereInput = { OR: [{ duplicateStatus: null }, { duplicateStatus: "DISMISSED" }] };

/** 確定した報酬の支払予定日の案内文(入金期日を過ぎていれば、入金確認後に案内する) */
function paymentDateText(outcomeDate: string): string {
  const date = effectivePartnerPaymentDate(
    { outcomeDate, advertiserPaid: false, scheduledPaymentDate: null, extraBilling: false },
    jstDate(),
  );
  const month = formatMonthJa(closingMonthOf(outcomeDate));
  return date
    ? `${month}分として、${formatYmdJa(date)}にお支払いの予定です(広告主からの入金確認後)。`
    : `${month}分として、広告主からの入金を確認しだい、お支払い予定日をお知らせします。`;
}

async function payoutMethodHint(userId: string): Promise<string> {
  const profile = await prisma.referrerProfile.findUnique({ where: { userId }, include: { bankAccount: true } });
  return effectivePayoutMethod(profile) ? "" : "報酬の受取方法をマイページで登録してください。";
}

/** 成果を確定する(広告主の承認、またはみなし承認)。確定した報酬は成果発生日の月で締めて翌月末に支払う。 */
async function confirm(
  a: ApplicationForOutcome,
  p: {
    status: "APPROVED" | "DEEMED_APPROVED";
    outcomeDate: string;
    via: "page" | "admin" | "";
    respondedAt: Date | null;
    confirmedAt: Date;
    // 割合報酬の算定対象の金額(広告主・運営が入力)。未入力なら報酬金額未確定
    baseAmount?: number | null;
    who: Who;
  },
): Promise<{ rewardAmount: number | null }> {
  const percentage = a.case.rewardType === "PERCENTAGE";
  const rate = a.case.rewardRateBp ?? 0;
  let rewardAmount: number | null;
  let baseAmount: number | null = null;
  if (percentage) {
    baseAmount = p.baseAmount ?? a.rewardBaseAmount ?? null;
    rewardAmount = baseAmount !== null && rate > 0 ? percentageReward(baseAmount, rate) : null;
  } else {
    rewardAmount = a.rewardAmount ?? a.case.rewardAmount;
  }
  const byAdmin = p.who.actor === "ADMIN";
  const now = new Date();
  // 割合報酬で金額が未報告なら、広告主に金額の入力をお願いする(みなし承認のお知らせで1回目を送る)
  const amountPending = percentage && rewardAmount === null;
  const { count } = await prisma.application.updateMany({
    // 状態を条件にして、同時に別の回答・みなし承認が先に確定していたら何もしない
    where: {
      id: a.id,
      outcomeStatus: CONFIRMABLE,
      rewardStatus: { not: "PAID" },
      progressStatus: { not: "INELIGIBLE" },
      ...(byAdmin ? {} : { needsReview: false, ...NOT_DUPLICATE }),
    },
    data: {
      outcomeStatus: p.status,
      outcomeDate: dateOfYmd(p.outcomeDate),
      advertiserRespondedAt: p.respondedAt,
      advertiserResponseVia: p.via,
      outcomeConfirmedAt: p.confirmedAt,
      progressStatus: "CONTRACTED",
      rewardStatus: "CONFIRMED",
      rewardAmount,
      rewardBaseAmount: percentage ? baseAmount : null,
      rewardRateBpApplied: percentage ? rate : null,
      ineligibleReason: null,
      needsReview: false,
      needsReviewReason: "",
      nextCheckAt: amountPending ? jstAt(addDays(jstDate(now), a.case.unansweredRecheckDays), CHECK_HOUR) : null,
      ...(amountPending ? { lastCheckAt: now, unansweredStreak: 0 } : {}),
      checksStoppedAt: null,
      checksStoppedReason: "",
    },
  });
  if (count === 0) throw new OutcomeConflictError();

  const statusText = p.status === "APPROVED" ? "成果の承認" : "みなし承認";
  await logEvent(a.id, {
    ...p.who,
    type: "OUTCOME",
    message: `${statusText}で成果確定(成果発生日 ${formatYmdJa(p.outcomeDate)}${
      rewardAmount !== null ? `・報酬 ${rewardAmount.toLocaleString("ja-JP")}円` : "・報酬金額未確定"
    }${percentage && baseAmount !== null ? `・算定対象 ${baseAmount.toLocaleString("ja-JP")}円 × ${rate / 100}%` : ""})`,
    data: { status: p.status, outcomeDate: p.outcomeDate, rewardAmount, baseAmount, rateBp: percentage ? rate : null, via: p.via },
  });

  const hint = await payoutMethodHint(a.referralLink.referrerId);
  await notifyReferrer(
    a.referralLink.referrerId,
    rewardAmount !== null
      ? `「${a.case.title}」の成果が確定しました(報酬 ${rewardAmount.toLocaleString("ja-JP")}円)。${paymentDateText(p.outcomeDate)}${hint}`
      : `「${a.case.title}」の成果が確定しました。報酬額は、広告主からの金額の報告後に確定します。${hint}`,
  );
  return { rewardAmount };
}

/** 広告主が成果を報告・承認した(成果確認ページ、または運営が代わりに記録) */
export async function approveOutcome(
  applicationId: string,
  p: { outcomeDate: string; via: "page" | "admin"; respondedAt: Date; baseAmount?: number | null; who: Who },
): Promise<void> {
  const a = await loadApplication(applicationId);
  if (!a) throw new Error(`application not found: ${applicationId}`);
  await confirm(a, {
    status: "APPROVED",
    outcomeDate: p.outcomeDate,
    via: p.via,
    respondedAt: p.respondedAt,
    confirmedAt: p.respondedAt,
    baseAmount: p.baseAmount,
    who: p.who,
  });
}

/**
 * 広告主が承認しなかった・キャンセル/成果条件未達を報告した。理由はパートナーにも表示する。
 * review: パートナーの成果報告と食い違う(パートナーは成果ありと報告済み)ため、自動では確定せず要確認にする。
 * 運営が確認して「確定」すると対象外になる(resolveReview)。
 */
export async function rejectOutcome(
  applicationId: string,
  p: { reason: string; via: "page" | "admin"; respondedAt: Date; who: Who; review: boolean },
): Promise<void> {
  const a = await loadApplication(applicationId);
  if (!a) throw new Error(`application not found: ${applicationId}`);
  const byAdmin = p.who.actor === "ADMIN";
  const { count } = await prisma.application.updateMany({
    where: {
      id: a.id,
      outcomeStatus: CONFIRMABLE,
      rewardStatus: { not: "PAID" },
      ...(byAdmin ? {} : { needsReview: false }),
    },
    data: {
      outcomeStatus: "REJECTED",
      advertiserRespondedAt: p.respondedAt,
      advertiserResponseVia: p.via,
      rewardStatus: "UNCONFIRMED",
      ineligibleReason: p.reason,
      approvalDeadline: null,
      nextCheckAt: null,
      ...(p.review
        ? {
            needsReview: true,
            needsReviewReason: "パートナーは成果ありと報告していますが、広告主は承認しない(キャンセル・成果条件未達)と回答しました。",
            needsReviewAt: p.respondedAt,
          }
        : { progressStatus: "INELIGIBLE", needsReview: false, needsReviewReason: "" }),
    },
  });
  if (count === 0) throw new OutcomeConflictError();
  await logEvent(a.id, {
    ...p.who,
    type: "OUTCOME",
    message: p.review
      ? `広告主が承認しない(理由: ${p.reason})。パートナーの成果報告と食い違うため要確認`
      : `成果未達・否認で確定(理由: ${p.reason})`,
    data: { status: "REJECTED", reason: p.reason, review: p.review, via: p.via },
  });
  await notifyReferrer(
    a.referralLink.referrerId,
    p.review
      ? `「${a.case.title}」について、広告主から成果を承認しない旨の回答がありました(理由: ${p.reason})。運営が内容を確認しています。`
      : `「${a.case.title}」は、広告主の確認の結果、成果の対象外となりました。理由: ${p.reason}`,
  );
}

/**
 * 運営が成果の確定・否認・取消を取り消す(誤って記録した場合)。支払済みのものは取り消せない。パートナーの
 * 報告があれば「広告主の確認待ち」に戻すが、承認期限は外す(自動でみなし承認にはしない。確認を依頼し直すと期限が付く)。
 */
export async function resetOutcome(applicationId: string, who: Who): Promise<void> {
  const a = await loadApplication(applicationId);
  if (!a) throw new Error(`application not found: ${applicationId}`);
  const { count } = await prisma.application.updateMany({
    where: { id: a.id, rewardStatus: { not: "PAID" }, payoutRequestId: null },
    data: {
      outcomeStatus: a.referrerReportedAt ? "AWAITING_ADVERTISER" : "NOT_REPORTED",
      approvalDeadline: null,
      outcomeDate: null,
      advertiserRespondedAt: null,
      advertiserResponseVia: "",
      outcomeConfirmedAt: null,
      advertiserPaidAt: null,
      rewardBaseAmount: null,
      rewardRateBpApplied: null,
      scheduledPaymentDate: null,
      paymentWaitingNotifiedAt: null,
      extraBillingDueDate: null,
      progressStatus:
        a.progressStatus === "CONTRACTED" || a.outcomeStatus === "REJECTED" || a.outcomeStatus === "VOIDED"
          ? "APPLIED"
          : a.progressStatus,
      rewardStatus: "UNCONFIRMED",
      rewardAmount: a.case.rewardType === "PERCENTAGE" ? null : a.rewardAmount,
      ineligibleReason: a.outcomeStatus === "REJECTED" || a.outcomeStatus === "VOIDED" ? null : a.ineligibleReason,
      needsReview: false,
      needsReviewReason: "",
      // 広告主の「成果発生済み・キャンセル」の回答も取り消す(進捗の確認をやり直す)
      ...(a.advertiserProgress === "OUTCOME_OCCURRED" || a.advertiserProgress === "CANCELLED"
        ? { advertiserProgress: null, advertiserProgressAt: null, advertiserReason: "" }
        : {}),
      checksStoppedAt: null,
      checksStoppedReason: "",
      unansweredStreak: 0,
    },
  });
  if (count === 0) throw new OutcomeConflictError();
  await logEvent(a.id, { ...who, type: "ADMIN", message: "成果の確認結果を取り消し(確認をやり直し)" });
  await refreshTracking(a.id);
}

/**
 * 運営が成果を取り消す(規約違反等。パートナー向け利用規約 第7条第6項)。未払いのものだけ。
 * 支払済みの報酬は、返還の記録(RewardAdjustment の CLAWBACK)で扱う。
 */
export async function voidOutcome(applicationId: string, reason: string, who: Who): Promise<void> {
  const a = await loadApplication(applicationId);
  if (!a) throw new Error(`application not found: ${applicationId}`);
  const { count } = await prisma.application.updateMany({
    where: { id: a.id, rewardStatus: { not: "PAID" }, payoutRequestId: null },
    data: {
      outcomeStatus: "VOIDED",
      rewardStatus: "UNCONFIRMED",
      progressStatus: "INELIGIBLE",
      ineligibleReason: reason,
      approvalDeadline: null,
      needsReview: false,
      needsReviewReason: "",
      nextCheckAt: null,
    },
  });
  if (count === 0) throw new OutcomeConflictError();
  await logEvent(a.id, { ...who, type: "ADMIN", message: `成果を取消(理由: ${reason})`, data: { status: "VOIDED", reason } });
  await notifyReferrer(a.referralLink.referrerId, `「${a.case.title}」の成果は取り消しとなりました。理由: ${reason}`);
}

/**
 * 要確認を解除する(運営が内容を確認した)。否認(REJECTED)のまま解除したら、成果未達として確定する。
 * それ以外は状態をそのままにして、自動の処理(進捗確認・支払)を再開する。
 */
export async function resolveReview(applicationId: string, note: string, who: Who): Promise<void> {
  const a = await loadApplication(applicationId);
  if (!a) throw new Error(`application not found: ${applicationId}`);
  if (!a.needsReview) throw new OutcomeConflictError();
  const finalizeRejection = a.outcomeStatus === "REJECTED";
  await prisma.application.update({
    where: { id: a.id },
    data: {
      needsReview: false,
      needsReviewReason: "",
      ...(finalizeRejection ? { progressStatus: "INELIGIBLE", rewardStatus: "UNCONFIRMED" } : {}),
    },
  });
  await logEvent(a.id, {
    ...who,
    type: "ADMIN",
    message: `要確認を解除${finalizeRejection ? "(成果未達・否認で確定)" : ""}${note ? `: ${note}` : ""}`,
  });
  if (finalizeRejection) {
    await notifyReferrer(
      a.referralLink.referrerId,
      `「${a.case.title}」は、確認の結果、成果の対象外となりました。理由: ${a.ineligibleReason ?? ""}`,
    );
  }
  await refreshTracking(a.id);
}

/**
 * 割合報酬の算定対象の金額を入力・訂正する(広告主・運営)。報酬額を自動で計算する(税込、1円未満切り上げ)。
 * 支払済みのものは変更できない(後から確定した追加分は追加報酬で記録する)。
 */
export async function setRewardBaseAmount(applicationId: string, baseAmount: number, who: Who): Promise<number> {
  const a = await loadApplication(applicationId);
  if (!a) throw new Error(`application not found: ${applicationId}`);
  if (a.case.rewardType !== "PERCENTAGE") throw new OutcomeConflictError("NOT_PERCENTAGE");
  const rate = a.rewardRateBpApplied ?? a.case.rewardRateBp ?? 0;
  if (rate <= 0) throw new OutcomeConflictError("NO_RATE");
  const rewardAmount = percentageReward(baseAmount, rate);
  const wasPending = a.rewardAmount === null;
  const { count } = await prisma.application.updateMany({
    where: {
      id: a.id,
      outcomeStatus: { in: ["APPROVED", "DEEMED_APPROVED"] },
      rewardStatus: "CONFIRMED",
      payoutRequestId: null,
    },
    data: { rewardBaseAmount: baseAmount, rewardRateBpApplied: rate, rewardAmount, nextCheckAt: null },
  });
  if (count === 0) throw new OutcomeConflictError();
  await logEvent(a.id, {
    ...who,
    type: "AMOUNT",
    message: `算定対象の金額を${wasPending ? "入力" : "変更"}: ${baseAmount.toLocaleString("ja-JP")}円 × ${rate / 100}% = 報酬 ${rewardAmount.toLocaleString("ja-JP")}円${
      !wasPending && a.rewardBaseAmount !== null ? `(変更前 ${a.rewardBaseAmount.toLocaleString("ja-JP")}円・報酬 ${a.rewardAmount?.toLocaleString("ja-JP")}円)` : ""
    }`,
    data: { baseAmount, rateBp: rate, rewardAmount, previousBaseAmount: a.rewardBaseAmount, previousRewardAmount: a.rewardAmount },
  });
  const outcomeDate = ymdOf(a.outcomeDate);
  await notifyReferrer(
    a.referralLink.referrerId,
    `「${a.case.title}」の報酬額が${wasPending ? "確定" : "変更"}されました(${rewardAmount.toLocaleString("ja-JP")}円)。${
      outcomeDate ? paymentDateText(outcomeDate) : ""
    }`,
  );
  return rewardAmount;
}

/**
 * 承認期限が過ぎた「広告主の確認待ち」を、みなし承認として確定する。何度実行しても同じ結果になる。
 * 要確認・重複候補は自動では確定しない。applicationId を渡すとその申込だけ(成果確認ページを開いたときなど)。
 */
export async function runDeemedApprovals(now: Date = new Date(), applicationId?: string): Promise<number> {
  const today = jstDate(now);
  const due = await prisma.application.findMany({
    where: {
      ...(applicationId ? { id: applicationId } : {}),
      outcomeStatus: "AWAITING_ADVERTISER",
      approvalDeadline: { lt: dateOfYmd(today) },
      progressStatus: { not: "INELIGIBLE" },
      rewardStatus: { not: "PAID" },
      needsReview: false,
      ...NOT_DUPLICATE,
    },
    include: outcomeInclude,
  });

  let confirmedCount = 0;
  for (const a of due) {
    const deadline = ymdOf(a.approvalDeadline)!;
    const outcomeDate = ymdOf(a.referrerOutcomeDate) ?? jstDate(a.referrerReportedAt ?? now);
    let rewardAmount: number | null;
    try {
      // 成果確定日は、承認期限の翌日(みなし承認が成立した日)
      ({ rewardAmount } = await confirm(a, {
        status: "DEEMED_APPROVED",
        outcomeDate,
        via: "",
        respondedAt: null,
        confirmedAt: jstStartOfDay(addDays(deadline, 1)),
        who: SYSTEM,
      }));
    } catch (err) {
      if (err instanceof OutcomeConflictError) continue;
      throw err;
    }
    confirmedCount++;

    const to = a.case.company.contactEmail.trim();
    const baseText = rewardBaseText(a.case);
    const amountRequest = rewardAmount === null && baseText ? { url: advertiserOutcomeUrl(await ensureToken(a)), rewardBaseText: baseText } : null;
    const email = buildDeemedApprovalEmail({
      companyName: a.case.company.name,
      contactName: a.case.company.contactName,
      inquiryNumber: inquiryNumberOf(a),
      caseTitle: a.case.title,
      applicantName: a.applicant.fullName,
      appliedOn: jstDate(a.createdAt),
      approvalDeadline: deadline,
      outcomeDate,
      paymentDueDate: advertiserPaymentDueDate(closingMonthOf(outcomeDate)),
      amountRequest,
    });
    const result = to ? mailFailure(to, await sendEmail(to, email.subject, email.text)) : mailFailure("", false);
    if (amountRequest && result.sent) {
      // 金額入力のお願いの1回目として数える
      await prisma.application.update({ where: { id: a.id }, data: { checkCount: { increment: 1 }, unansweredStreak: 1 } });
    }
    await logEvent(a.id, {
      actor: "SYSTEM",
      type: "NOTIFICATION",
      message: `みなし承認のお知らせを広告主に送信(${emailResultLabel(result)})${amountRequest ? "。算定対象の金額の入力をお願い" : ""}`,
      data: { kind: "DEEMED_APPROVAL", email: result.sent },
    });
  }
  return confirmedCount;
}

/** 報酬の受取方法。未登録でも以前から口座を登録している方は銀行振込として扱う。 */
export function effectivePayoutMethod(
  profile: { payoutMethod: "BANK_TRANSFER" | "DIGITAL_GIFT" | null; bankAccount?: unknown | null; giftEmail?: string } | null,
): "BANK_TRANSFER" | "DIGITAL_GIFT" | null {
  if (!profile) return null;
  if (profile.payoutMethod) return profile.payoutMethod;
  return profile.bankAccount ? "BANK_TRANSFER" : null;
}
