import { prisma, type ProgressAnswer } from "@nesicle/db";
import { formatYmdJa, isValidYmd, jstDate, PROGRESS_ANSWER_LABEL_JA } from "@nesicle/shared";
import { buildChecksEmail, type CheckEmailItem } from "./advertiserEmail.js";
import { logEvent } from "./events.js";
import { lineResultLabel, notifyReferrer } from "./lineNotify.js";
import { sendEmail } from "./mailer.js";
import {
  advertiserOutcomeUrl,
  approveOutcome,
  dateOfYmd,
  emailResultLabel,
  ensureToken,
  inquiryNumberOf,
  loadApplication,
  mailFailure,
  outcomeInclude,
  rejectOutcome,
  requestAdvertiserConfirmation,
  rewardBaseText,
  ymdOf,
  type ApplicationForOutcome,
  type NotifyResult,
  type Who,
} from "./outcome.js";
import { allowedAnswers, computeNextCheck, phase1State, refreshTracking, trackState } from "./tracking.js";

/**
 * 成果発生前の進捗の回答(広告主・パートナー)と、進捗確認の自動通知。
 *
 * 回答の扱い:
 * - パートナー「成果発生済み」: 成果報告。広告主に成果の確認を依頼する(承認期限・みなし承認)
 * - 広告主「成果発生済み」: 成果の報告・承認で確定(割合報酬は算定対象の金額も入力)
 * - 広告主「キャンセル・成果条件未達」: パートナーから成果の報告がなければ成果未達で確定し、パートナーに通知。
 *   パートナーが成果ありと報告済みなら(承認しない)、食い違いとして要確認
 * - パートナー「キャンセル・成果条件未達」: 広告主にすぐ確認を送り、回答がなければ再通知
 * - 実施予定日確定・日程調整中/進行中・分からない(パートナーのみ): 次の確認日を決め直す
 * - 食い違い(要確認、自動では確定しない): 成果未達の確定後にパートナーが成果を報告/確定後にパートナーがキャンセルを
 *   報告/パートナーのキャンセル報告に対し広告主が成果発生を報告
 * 回答はすべて履歴に残す。成果発生前の進捗は回答後も変更できる。
 */

export type Party = "ADVERTISER" | "PARTNER";

export class ProgressInputError extends Error {}
export class ProgressConflictError extends Error {}

export interface ProgressInput {
  answer: ProgressAnswer;
  date?: string;
  reason?: string;
  baseAmount?: number | null;
}

const partyLabel = (p: Party) => (p === "ADVERTISER" ? "広告主" : "パートナー");

function describeAnswer(input: ProgressInput): string {
  const label = PROGRESS_ANSWER_LABEL_JA[input.answer];
  if (input.answer === "OUTCOME_OCCURRED" && input.date) return `${label}(成果発生日 ${formatYmdJa(input.date)})`;
  if (input.answer === "SCHEDULED" && input.date) return `${label}(実施予定日 ${formatYmdJa(input.date)})`;
  if (input.answer === "CANCELLED" && input.reason) return `${label}(理由: ${input.reason})`;
  return label;
}

/** 入力の確認(日付・理由・金額)。正しくなければ ProgressInputError */
function validate(a: ApplicationForOutcome, party: Party, input: ProgressInput, who: Who): void {
  const today = jstDate();
  if (input.answer === "UNKNOWN" && party === "ADVERTISER") throw new ProgressInputError("この回答は選べません。");
  if (input.answer === "OUTCOME_OCCURRED") {
    if (!input.date || !isValidYmd(input.date)) throw new ProgressInputError("成果発生日を入力してください。");
    if (input.date > today) throw new ProgressInputError("成果発生日に、未来の日付は選べません。");
    if (input.date < jstDate(a.createdAt)) throw new ProgressInputError("成果発生日は、お申し込みの日以降の日付を選んでください。");
    // 割合報酬の案件で広告主が成果を報告するときは、算定対象の金額が必要(運営の代理入力は後からでもよい)
    if (
      party === "ADVERTISER" &&
      who.actor === "ADVERTISER" &&
      a.case.rewardType === "PERCENTAGE" &&
      (input.baseAmount === undefined || input.baseAmount === null)
    ) {
      throw new ProgressInputError(`算定対象の金額(${rewardBaseText(a.case)})を入力してください。`);
    }
  }
  if (input.answer === "SCHEDULED") {
    if (!input.date || !isValidYmd(input.date)) throw new ProgressInputError("実施予定日を入力してください。");
    if (input.date < today) throw new ProgressInputError("実施予定日は、今日以降の日付を選んでください。");
  }
  if (input.answer === "CANCELLED" && !input.reason?.trim()) {
    throw new ProgressInputError("キャンセル・成果条件未達の理由を入力してください。");
  }
  if (input.baseAmount !== undefined && input.baseAmount !== null) {
    if (!Number.isInteger(input.baseAmount) || input.baseAmount < 0) throw new ProgressInputError("金額は0以上の整数で入力してください。");
  }
}

/** 回答を記録する(両者の最新の回答・回答日時)。成果発生前の進捗の確認の回数は、新しい回答で数え直す */
async function saveAnswer(a: ApplicationForOutcome, party: Party, input: ProgressInput, now: Date, extra: Record<string, unknown> = {}) {
  const fields =
    party === "ADVERTISER"
      ? {
          advertiserProgress: input.answer,
          advertiserProgressAt: now,
          advertiserScheduledDate: input.answer === "SCHEDULED" ? dateOfYmd(input.date!) : null,
          advertiserReason: input.answer === "CANCELLED" ? input.reason!.trim() : "",
        }
      : {
          partnerProgress: input.answer,
          partnerProgressAt: now,
          partnerScheduledDate: input.answer === "SCHEDULED" ? dateOfYmd(input.date!) : null,
          partnerReason: input.answer === "CANCELLED" ? input.reason!.trim() : "",
        };
  await prisma.application.update({ where: { id: a.id }, data: { ...fields, unansweredStreak: 0, ...extra } });
}

async function markReview(applicationId: string, reason: string, now: Date) {
  await prisma.application.update({
    where: { id: applicationId },
    data: { needsReview: true, needsReviewReason: reason, needsReviewAt: now, nextCheckAt: null },
  });
}

/**
 * 進捗の回答を受け付ける(パートナー・広告主・運営の代理入力)。結果の状態を返す。
 * 運営の代理入力(who.actor === "ADMIN")は食い違いの判定をせず、そのとおりに記録する。
 */
export async function recordProgressAnswer(
  applicationId: string,
  party: Party,
  input: ProgressInput,
  who: Who,
  now: Date = new Date(),
): Promise<{ result: "RECORDED" | "OUTCOME_REPORTED" | "CONFIRMED" | "REJECTED" | "NEEDS_REVIEW" }> {
  const a = await loadApplication(applicationId);
  if (!a) throw new ProgressConflictError("申込が見つかりません。");
  const byAdmin = who.actor === "ADMIN";
  if (!byAdmin && !allowedAnswers(a, party).includes(input.answer)) {
    throw new ProgressConflictError("現在の状況では、この回答はできません。");
  }
  if (byAdmin && (a.rewardStatus === "PAID" || a.payoutRequestId)) {
    throw new ProgressConflictError("支払済みの申込の進捗は変更できません。");
  }
  validate(a, party, input, who);
  const reason = input.reason?.trim() ?? "";
  const answerText = `${partyLabel(party)}の回答: ${describeAnswer(input)}`;

  // ---- パートナー ----
  if (party === "PARTNER") {
    if (input.answer === "OUTCOME_OCCURRED") {
      if (a.outcomeStatus === "REJECTED" && !byAdmin) {
        await saveAnswer(a, party, input, now, { referrerOutcomeDate: dateOfYmd(input.date!) });
        await markReview(a.id, `成果未達・否認の確定後に、パートナーが成果発生を報告しました(成果発生日 ${formatYmdJa(input.date!)})。`, now);
        await logEvent(a.id, { ...who, type: "PROGRESS", message: `${answerText}。成果未達の確定後の報告のため要確認` });
        return { result: "NEEDS_REVIEW" };
      }
      await saveAnswer(a, party, input, now, {
        referrerReportedAt: now,
        referrerOutcomeDate: dateOfYmd(input.date!),
        nextCheckAt: null,
      });
      await logEvent(a.id, { ...who, type: "PROGRESS", message: `${answerText}(成果報告)` });
      // 広告主に成果の確認を依頼する(メールを送れたら承認期限を設ける)
      await requestAdvertiserConfirmation(a.id, now).catch((err) => console.error("[progress] confirmation request failed", err));
      return { result: "OUTCOME_REPORTED" };
    }

    if (input.answer === "CANCELLED") {
      if ((a.outcomeStatus === "APPROVED" || a.outcomeStatus === "DEEMED_APPROVED") && !byAdmin) {
        await saveAnswer(a, party, input, now);
        await markReview(a.id, `成果の確定後に、パートナーがキャンセル・成果条件未達を報告しました(理由: ${reason})。`, now);
        await logEvent(a.id, { ...who, type: "PROGRESS", message: `${answerText}。成果確定後の報告のため要確認` });
        return { result: "NEEDS_REVIEW" };
      }
      // 自分の成果報告を取り下げる場合は、広告主への確認依頼(承認期限)も取り下げる
      const withdraw =
        a.outcomeStatus === "AWAITING_ADVERTISER"
          ? { outcomeStatus: "NOT_REPORTED" as const, approvalDeadline: null, referrerReportedAt: null, referrerOutcomeDate: null }
          : {};
      await saveAnswer(a, party, input, now, withdraw);
      await logEvent(a.id, {
        ...who,
        type: "PROGRESS",
        message: `${answerText}${a.outcomeStatus === "AWAITING_ADVERTISER" ? "(成果報告を取り下げ)" : ""}`,
      });
      // 広告主にすぐ確認を送る(回答がなければ再通知)
      await sendCheckNow(a.id, "PARTNER_CANCELLED", now);
      return { result: "RECORDED" };
    }

    // 実施予定日確定・日程調整中/進行中・分からない
    await saveAnswer(a, party, input, now);
    await logEvent(a.id, { ...who, type: "PROGRESS", message: answerText });
    await refreshTracking(a.id, { resumeLongUnanswered: true });
    return { result: "RECORDED" };
  }

  // ---- 広告主(運営の代理入力を含む) ----
  if (input.answer === "OUTCOME_OCCURRED") {
    // パートナーがキャンセルと報告している(広告主の確認待ち)のに、広告主が成果発生を報告: 食い違い
    if (!byAdmin && a.outcomeStatus === "NOT_REPORTED" && phase1State(a).kind === "PARTNER_CANCELLED") {
      await saveAnswer(a, party, input, now, {
        outcomeDate: dateOfYmd(input.date!),
        ...(input.baseAmount !== undefined && input.baseAmount !== null ? { rewardBaseAmount: input.baseAmount } : {}),
      });
      await markReview(a.id, "パートナーはキャンセルと報告していますが、広告主は成果発生を報告しました。", now);
      await logEvent(a.id, { ...who, type: "PROGRESS", message: `${answerText}。パートナーのキャンセル報告と食い違うため要確認` });
      return { result: "NEEDS_REVIEW" };
    }
    await saveAnswer(a, party, input, now);
    await logEvent(a.id, { ...who, type: "PROGRESS", message: answerText });
    await approveOutcome(a.id, {
      outcomeDate: input.date!,
      via: byAdmin ? "admin" : "page",
      respondedAt: now,
      baseAmount: input.baseAmount ?? null,
      who,
    });
    return { result: "CONFIRMED" };
  }

  if (input.answer === "CANCELLED") {
    // パートナーが成果ありと報告済み(承認待ち)なら、承認しない回答は食い違いとして要確認
    const review = !byAdmin && a.outcomeStatus === "AWAITING_ADVERTISER";
    await saveAnswer(a, party, input, now);
    await rejectOutcome(a.id, { reason, via: byAdmin ? "admin" : "page", respondedAt: now, who, review });
    return { result: review ? "NEEDS_REVIEW" : "REJECTED" };
  }

  // 実施予定日確定・日程調整中/進行中
  if (a.outcomeStatus !== "NOT_REPORTED") throw new ProgressConflictError("現在の状況では、この回答はできません。");
  await saveAnswer(a, party, input, now);
  await logEvent(a.id, { ...who, type: "PROGRESS", message: answerText });
  await refreshTracking(a.id, { resumeLongUnanswered: true });
  return { result: "RECORDED" };
}

// ---- 自動通知 ----

type CheckKind = "PROGRESS" | "PARTNER_CANCELLED" | "AMOUNT";

function emailItem(a: ApplicationForOutcome, kind: CheckKind, token: string): CheckEmailItem {
  let note: string | undefined;
  if (kind === "PARTNER_CANCELLED") note = `パートナーからの報告: キャンセル・成果条件未達(理由: ${a.partnerReason})`;
  else if (kind === "PROGRESS" && a.partnerProgress && a.partnerProgress !== "OUTCOME_OCCURRED") {
    const date = ymdOf(a.partnerScheduledDate);
    note = `パートナーの回答: ${PROGRESS_ANSWER_LABEL_JA[a.partnerProgress]}${date ? `(実施予定日 ${formatYmdJa(date)})` : ""}`;
  }
  return {
    kind,
    inquiryNumber: inquiryNumberOf(a),
    caseTitle: a.case.title,
    applicantName: a.applicant.fullName,
    appliedOn: jstDate(a.createdAt),
    url: advertiserOutcomeUrl(token),
    note,
    rewardBaseText: rewardBaseText(a.case) ?? undefined,
  };
}

const KIND_LABEL: Record<CheckKind, string> = {
  PROGRESS: "進捗確認",
  PARTNER_CANCELLED: "キャンセル報告の確認",
  AMOUNT: "算定対象の金額の入力のお願い",
};

/** 1件分の通知を送った結果を記録し、次の確認日時を決める */
async function recordCheck(
  a: ApplicationForOutcome,
  kind: CheckKind,
  now: Date,
  email: NotifyResult,
  line: boolean | null,
): Promise<void> {
  const delivered = email.sent || line === true;
  const updated = await prisma.application.update({
    where: { id: a.id },
    data: {
      lastCheckAt: now,
      checkCount: { increment: 1 },
      // 実際に届いた通知だけを「回答がないまま送った回数」に数える
      ...(delivered ? { unansweredStreak: { increment: 1 } } : {}),
      ...(email.sent ? { advertiserNotifiedAt: now } : {}),
    },
    include: { case: true },
  });
  await prisma.application.update({ where: { id: a.id }, data: { nextCheckAt: computeNextCheck(updated) } });
  const lineText = line === null ? "" : ` / パートナー: ${lineResultLabel(line)}`;
  await logEvent(a.id, {
    actor: "SYSTEM",
    type: "NOTIFICATION",
    message: `${KIND_LABEL[kind]}を送信(${updated.checkCount}回目。広告主: ${emailResultLabel(email)}${lineText})`,
    data: { kind, email: email.sent, line, checkCount: updated.checkCount },
  });
}

/** パートナーのキャンセル報告の確認など、すぐ送る1件分の通知(広告主だけ) */
async function sendCheckNow(applicationId: string, kind: CheckKind, now: Date): Promise<void> {
  const a = await loadApplication(applicationId);
  if (!a) return;
  const token = await ensureToken(a);
  const to = a.case.company.contactEmail.trim();
  let email: NotifyResult = mailFailure("", false);
  if (to) {
    const mail = buildChecksEmail({ companyName: a.case.company.name, contactName: a.case.company.contactName, items: [emailItem(a, kind, token)] });
    email = mailFailure(to, await sendEmail(to, mail.subject, mail.text));
  }
  await recordCheck(a, kind, now, email, null);
}

/**
 * 確認日時が来た申込に、進捗確認(または金額入力のお願い)を送る。広告主へのメールは掲載企業ごと、パートナーへの
 * LINEはパートナーごとに1通にまとめる。回答がないまま上限回数に達した申込は自動通知を止め、長期未確定にする。
 */
export async function runProgressChecks(now: Date = new Date()): Promise<{ sent: number; stopped: number }> {
  const due = await prisma.application.findMany({
    where: { nextCheckAt: { lte: now }, checksStoppedAt: null },
    include: outcomeInclude,
    orderBy: { createdAt: "asc" },
  });

  const plans: Array<{ a: ApplicationForOutcome; kind: CheckKind }> = [];
  let stopped = 0;
  for (const a of due) {
    const state = trackState(a);
    if (state.kind === "DONE") {
      await prisma.application.update({ where: { id: a.id }, data: { nextCheckAt: null } });
      continue;
    }
    // 回答がないまま、初回 + 上限回数の再通知を送り終えていたら止める
    if (a.unansweredStreak >= a.case.maxRechecks + 1) {
      await prisma.application.update({
        where: { id: a.id },
        data: { nextCheckAt: null, checksStoppedAt: now, checksStoppedReason: "LONG_UNANSWERED" },
      });
      await logEvent(a.id, {
        actor: "SYSTEM",
        type: "NOTIFICATION",
        message: `回答がないまま再通知が上限(${a.case.maxRechecks}回)に達したため、自動の${state.kind === "AMOUNT_PENDING" ? "金額入力のお願い" : "進捗確認"}を停止(長期未確定)`,
      });
      stopped++;
      continue;
    }
    plans.push({ a, kind: state.kind === "AMOUNT_PENDING" ? "AMOUNT" : state.kind === "PARTNER_CANCELLED" ? "PARTNER_CANCELLED" : "PROGRESS" });
  }

  // 広告主へのメール(掲載企業ごとにまとめる)
  const byCompany = new Map<string, Array<{ a: ApplicationForOutcome; kind: CheckKind }>>();
  for (const p of plans) {
    const list = byCompany.get(p.a.case.companyId) ?? [];
    list.push(p);
    byCompany.set(p.a.case.companyId, list);
  }
  const emailResult = new Map<string, NotifyResult>();
  for (const list of byCompany.values()) {
    const company = list[0].a.case.company;
    const to = company.contactEmail.trim();
    if (!to) {
      for (const p of list) emailResult.set(p.a.id, mailFailure("", false));
      continue;
    }
    const items: CheckEmailItem[] = [];
    for (const p of list) items.push(emailItem(p.a, p.kind, await ensureToken(p.a)));
    const mail = buildChecksEmail({ companyName: company.name, contactName: company.contactName, items });
    const result = mailFailure(to, await sendEmail(to, mail.subject, mail.text));
    for (const p of list) emailResult.set(p.a.id, result);
  }

  // パートナーへのLINE(進捗確認だけ。パートナーごとに1通)
  const byPartner = new Map<string, Array<{ a: ApplicationForOutcome }>>();
  for (const p of plans) {
    if (p.kind !== "PROGRESS") continue;
    const list = byPartner.get(p.a.referralLink.referrerId) ?? [];
    list.push(p);
    byPartner.set(p.a.referralLink.referrerId, list);
  }
  const lineResult = new Map<string, boolean>();
  for (const [userId, list] of byPartner) {
    const names = list.slice(0, 3).map((p) => `・${p.a.applicant.fullName}さん(${p.a.case.title})`);
    const sent = await notifyReferrer(
      userId,
      [
        `紹介した方の進捗について、回答をお願いします(${list.length}件)。`,
        ...names,
        ...(list.length > 3 ? [`ほか${list.length - 3}件`] : []),
        "LINEミニアプリ「OPTAS」の「紹介状況」から回答できます。",
      ].join("\n"),
    );
    for (const p of list) lineResult.set(p.a.id, sent);
  }

  for (const p of plans) {
    await recordCheck(p.a, p.kind, now, emailResult.get(p.a.id)!, p.kind === "PROGRESS" ? (lineResult.get(p.a.id) ?? false) : null);
  }
  return { sent: plans.length, stopped };
}

/** 運営が自動通知を止める・再開する */
export async function setChecksStopped(applicationId: string, stop: boolean, who: Who): Promise<void> {
  if (stop) {
    await prisma.application.update({
      where: { id: applicationId },
      data: { checksStoppedAt: new Date(), checksStoppedReason: "ADMIN", nextCheckAt: null },
    });
    await logEvent(applicationId, { ...who, type: "ADMIN", message: "自動通知を停止" });
  } else {
    await prisma.application.update({
      where: { id: applicationId },
      data: { checksStoppedAt: null, checksStoppedReason: "", unansweredStreak: 0 },
    });
    await logEvent(applicationId, { ...who, type: "ADMIN", message: "自動通知を再開" });
    await refreshTracking(applicationId);
  }
}
