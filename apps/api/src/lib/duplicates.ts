import { prisma } from "@nesicle/db";
import { formatInquiryNumber } from "@nesicle/shared";
import { normalizeEmail, normalizePhone } from "./applicantIdentity.js";
import { logEvent } from "./events.js";
import { notifyReferrer } from "./lineNotify.js";
import { resetOutcome, type Who } from "./outcome.js";
import { refreshTracking } from "./tracking.js";

/**
 * 重複申込の判定。同じ案件で、電話番号またはメールアドレスのいずれかが一致する申込があれば、新しい申込を
 * 重複候補にする(最初の有効な申込に紐づくパートナーを優先)。重複候補は自動の進捗確認・確定・支払の対象にせず、
 * 運営が管理画面で申込履歴を確認して判定・修正する。
 * (電話番号とメールアドレスの両方が一致する同じ方の再申込は、申込を作らずに最初の申込を使うため、ここには来ない)
 */

const isValid = (a: { progressStatus: string; duplicateStatus: string | null }) =>
  a.progressStatus !== "INELIGIBLE" && a.duplicateStatus !== "CONFIRMED";

/** 新しく作った申込を、重複候補か判定する。重複候補にした件数を返す */
export async function detectDuplicates(applicationIds: string[]): Promise<number> {
  let marked = 0;
  for (const id of applicationIds) {
    const a = await prisma.application.findUnique({ where: { id }, include: { applicant: true } });
    if (!a) continue;
    const email = normalizeEmail(a.applicant.email);
    const phone = normalizePhone(a.applicant.phone);
    const others = await prisma.application.findMany({
      where: { caseId: a.caseId, id: { not: a.id }, createdAt: { lte: a.createdAt } },
      include: { applicant: true, referralLink: { include: { referrer: true } } },
      orderBy: { createdAt: "asc" },
    });
    const first = others.find(
      (o) =>
        isValid(o) &&
        o.applicantId !== a.applicantId &&
        ((email && normalizeEmail(o.applicant.email) === email) || (phone && normalizePhone(o.applicant.phone) === phone)),
    );
    if (!first) continue;
    await prisma.application.update({
      where: { id: a.id },
      data: { duplicateOfId: first.id, duplicateStatus: "CANDIDATE", nextCheckAt: null },
    });
    const matched = [
      normalizeEmail(first.applicant.email) === email ? "メールアドレス" : null,
      normalizePhone(first.applicant.phone) === phone ? "電話番号" : null,
    ]
      .filter(Boolean)
      .join("・");
    await logEvent(a.id, {
      actor: "SYSTEM",
      type: "DUPLICATE",
      message: `重複候補: 同じ案件の申込 ${formatInquiryNumber(first.applicant.inquiryNumber, first.inquirySeq)}(${first.applicant.fullName}さん・紹介者 ${first.referralLink.referrer.displayName})と${matched}が一致`,
      data: { duplicateOfId: first.id, matched },
    });
    marked++;
  }
  return marked;
}

export class DuplicateError extends Error {}

const DUPLICATE_REASON = "重複申込のため対象外(同じ案件の最初の有効な申込を優先)";

/**
 * 運営による判定・修正。
 * - CONFIRM: 重複と判定(この申込は対象外。最初の申込を優先)
 * - DISMISS: 重複ではない
 * - PREFER_THIS: こちらを優先する(もう一方を重複として対象外にする)
 * - UNDO: 重複と判定して対象外にしたのを取り消す(誤って判定したとき。対象に戻し、進捗の確認をやり直す)
 */
export async function resolveDuplicate(
  applicationId: string,
  action: "CONFIRM" | "DISMISS" | "PREFER_THIS" | "UNDO",
  who: Who,
) {
  const a = await prisma.application.findUnique({
    where: { id: applicationId },
    include: { case: true, referralLink: true, duplicateOf: { include: { case: true, referralLink: true, applicant: true } } },
  });
  if (!a || !a.duplicateStatus) throw new DuplicateError("重複候補ではありません。");

  if (action === "UNDO") {
    if (a.duplicateStatus !== "CONFIRMED") throw new DuplicateError("重複と判定した申込ではありません。");
    // 確定済みだった成果を重複で取り消した場合は、確認結果ごと取り消して確認をやり直す
    if (a.outcomeStatus === "VOIDED") await resetOutcome(a.id, who);
    else if (a.progressStatus === "INELIGIBLE" && a.ineligibleReason === DUPLICATE_REASON) {
      await prisma.application.update({ where: { id: a.id }, data: { progressStatus: "APPLIED", ineligibleReason: null } });
    }
    await prisma.application.update({ where: { id: a.id }, data: { duplicateStatus: "DISMISSED" } });
    await logEvent(a.id, { ...who, type: "DUPLICATE", message: "重複の判定を取り消し(対象に戻す)" });
    await refreshTracking(a.id);
    await notifyReferrer(a.referralLink.referrerId, `「${a.case.title}」のお申し込みは、確認の結果、引き続き対象となりました。`);
    return;
  }

  if (action === "DISMISS") {
    await prisma.application.update({ where: { id: a.id }, data: { duplicateStatus: "DISMISSED" } });
    await logEvent(a.id, { ...who, type: "DUPLICATE", message: "重複ではないと判定" });
    await refreshTracking(a.id);
    return;
  }

  // 対象外にする側(CONFIRM はこの申込、PREFER_THIS は最初の申込)
  const loser = action === "CONFIRM" ? a : a.duplicateOf;
  if (!loser) throw new DuplicateError("比較する申込が見つかりません。");
  if (loser.rewardStatus === "PAID" || loser.payoutRequestId) {
    throw new DuplicateError("支払済みの申込は対象外にできません。");
  }
  const reason = DUPLICATE_REASON;
  await prisma.application.update({
    where: { id: loser.id },
    data: {
      duplicateStatus: "CONFIRMED",
      ...(action === "PREFER_THIS" ? { duplicateOfId: a.id } : {}),
      progressStatus: "INELIGIBLE",
      ineligibleReason: reason,
      rewardStatus: "UNCONFIRMED",
      outcomeStatus: loser.outcomeStatus === "APPROVED" || loser.outcomeStatus === "DEEMED_APPROVED" ? "VOIDED" : loser.outcomeStatus,
      approvalDeadline: null,
      nextCheckAt: null,
    },
  });
  if (action === "PREFER_THIS") {
    await prisma.application.update({ where: { id: a.id }, data: { duplicateStatus: "DISMISSED", duplicateOfId: null } });
    await refreshTracking(a.id);
  }
  await logEvent(loser.id, { ...who, type: "DUPLICATE", message: `重複と判定し対象外に${action === "PREFER_THIS" ? "(後の申込を優先)" : ""}` });
  if (loser.id !== a.id) await logEvent(a.id, { ...who, type: "DUPLICATE", message: "こちらの申込を優先(もう一方を重複として対象外に)" });
  await notifyReferrer(loser.referralLink.referrerId, `「${loser.case.title}」のお申し込みは、${reason}となりました。`);
}
