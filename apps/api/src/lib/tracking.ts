import { prisma, type Application, type Case, type ProgressAnswer } from "@nesicle/db";
import { addDays, jstAt, jstDate } from "@nesicle/shared";

/**
 * 成果発生前の進捗管理と、成果確定後の金額入力のお願いの「次の確認」を決めるルール。
 *
 * - 申込から N 日(案件の progressCheckDays、既定3日)たっても成果の報告がなければ、広告主(メール)と
 *   パートナー(LINE)に進捗確認を送る
 * - 回答に応じて次の確認日を決める
 *   - 実施予定日確定: 実施予定日の翌日(それまで通常の確認は止める。予定日が変われば変更後の日付で)
 *   - 日程調整中・進行中: 回答から N 日後(既定7日)
 *   - 現在の状況が分からない(パートナー): 回答から N 日後(既定7日)
 *   - パートナーからのキャンセル報告: すぐ広告主に確認を送り、回答がなければ N 日後(既定3日)に再通知
 *   - 回答がない: 前回の確認から N 日後(既定3日)に再通知
 * - 回答がないまま再通知が上限回数(既定3回)に達したら自動通知を止め、長期未確定として管理する
 *   (成果の報告・確定はその後もできる。成果報告後の承認期限・みなし承認には影響しない)
 * - 割合報酬で、成果は確定したが算定対象の金額が未報告のときは、広告主に金額の入力のお願いを同じ間隔で送る
 * 通知はいずれも日本時間の10時に送る。
 */

export const CHECK_HOUR = 10;

export type TrackState =
  | { kind: "DONE" }
  | { kind: "UNANSWERED" }
  | { kind: "SCHEDULED"; date: string }
  | { kind: "IN_PROGRESS" }
  | { kind: "UNKNOWN" }
  | { kind: "PARTNER_CANCELLED" }
  | { kind: "AMOUNT_PENDING" };

export type TrackingApplication = Pick<
  Application,
  | "createdAt"
  | "outcomeStatus"
  | "progressStatus"
  | "rewardStatus"
  | "rewardAmount"
  | "duplicateStatus"
  | "needsReview"
  | "advertiserProgress"
  | "advertiserProgressAt"
  | "advertiserScheduledDate"
  | "partnerProgress"
  | "partnerProgressAt"
  | "partnerScheduledDate"
  | "checkCount"
  | "lastCheckAt"
  | "checksStoppedAt"
  | "outcomeConfirmedAt"
  | "payoutRequestId"
> & {
  case: Pick<
    Case,
    "rewardType" | "progressCheckDays" | "unansweredRecheckDays" | "inProgressRecheckDays" | "unknownRecheckDays" | "maxRechecks"
  >;
};

const ymd = (d: Date) => d.toISOString().slice(0, 10);
const at = (day: string) => jstAt(day, CHECK_HOUR);

/** 成果発生前(成果の報告がまだ)で、進捗を追いかける申込か */
export function isPhase1(a: TrackingApplication): boolean {
  return (
    a.outcomeStatus === "NOT_REPORTED" &&
    a.progressStatus !== "INELIGIBLE" &&
    a.duplicateStatus !== "CANDIDATE" &&
    a.duplicateStatus !== "CONFIRMED"
  );
}

/** 割合報酬で、成果は確定したが報酬額(算定対象の金額)が未確定 */
export function isAmountPending(a: Pick<TrackingApplication, "outcomeStatus" | "rewardStatus" | "rewardAmount" | "case">): boolean {
  return (
    (a.outcomeStatus === "APPROVED" || a.outcomeStatus === "DEEMED_APPROVED") &&
    a.rewardStatus === "CONFIRMED" &&
    a.rewardAmount === null &&
    a.case.rewardType === "PERCENTAGE"
  );
}

interface Answer {
  party: "ADVERTISER" | "PARTNER";
  answer: ProgressAnswer;
  at: Date;
  date: Date | null;
}

function answersOf(a: TrackingApplication): Answer[] {
  const list: Answer[] = [];
  if (a.advertiserProgress && a.advertiserProgressAt) {
    list.push({ party: "ADVERTISER", answer: a.advertiserProgress, at: a.advertiserProgressAt, date: a.advertiserScheduledDate });
  }
  if (a.partnerProgress && a.partnerProgressAt) {
    list.push({ party: "PARTNER", answer: a.partnerProgress, at: a.partnerProgressAt, date: a.partnerScheduledDate });
  }
  return list;
}

/** 成果発生前の進捗の状態(両者の最新の回答から) */
export function phase1State(a: TrackingApplication): TrackState {
  // 成果発生済み・広告主のキャンセルは成果の扱いになるため、進捗の判断には使わない
  let candidates = answersOf(a).filter(
    (x) => x.answer !== "OUTCOME_OCCURRED" && !(x.party === "ADVERTISER" && x.answer === "CANCELLED"),
  );
  // パートナーの「分からない」は、広告主からの情報(実施予定日・進行中)より優先しない
  if (candidates.some((x) => x.party === "ADVERTISER" && (x.answer === "SCHEDULED" || x.answer === "IN_PROGRESS"))) {
    candidates = candidates.filter((x) => !(x.party === "PARTNER" && x.answer === "UNKNOWN"));
  }
  if (candidates.length === 0) return { kind: "UNANSWERED" };
  const latest = candidates.reduce((p, q) => (q.at > p.at ? q : p));
  switch (latest.answer) {
    case "CANCELLED":
      return { kind: "PARTNER_CANCELLED" };
    case "SCHEDULED":
      return latest.date ? { kind: "SCHEDULED", date: ymd(latest.date) } : { kind: "IN_PROGRESS" };
    case "UNKNOWN":
      return { kind: "UNKNOWN" };
    default:
      return { kind: "IN_PROGRESS" };
  }
}

/** 自動通知の対象としての状態。要確認・重複候補・支払済み等は対象外(DONE) */
export function trackState(a: TrackingApplication): TrackState {
  if (a.needsReview || a.payoutRequestId) return { kind: "DONE" };
  if (isAmountPending(a)) return { kind: "AMOUNT_PENDING" };
  if (!isPhase1(a)) return { kind: "DONE" };
  return phase1State(a);
}

function latestAnswerAt(a: TrackingApplication): Date | null {
  const times = [a.advertiserProgressAt, a.partnerProgressAt].filter((t): t is Date => t !== null);
  return times.length ? new Date(Math.max(...times.map((t) => t.getTime()))) : null;
}

/** 次に確認(通知)を送る日時。DONE なら null */
export function computeNextCheck(a: TrackingApplication, state: TrackState = trackState(a)): Date | null {
  const c = a.case;
  const last = a.lastCheckAt;
  const lastDay = last ? jstDate(last) : null;
  const answerAt = latestAnswerAt(a);
  const answeredSinceLast = answerAt !== null && (!last || answerAt > last);
  switch (state.kind) {
    case "DONE":
      return null;
    case "UNANSWERED":
      return a.checkCount === 0 || !lastDay
        ? at(addDays(jstDate(a.createdAt), c.progressCheckDays))
        : at(addDays(lastDay, c.unansweredRecheckDays));
    case "SCHEDULED": {
      const due = at(addDays(state.date, 1));
      if (!last || last < due) return due;
      return at(addDays(lastDay!, c.unansweredRecheckDays));
    }
    case "IN_PROGRESS":
    case "UNKNOWN": {
      const days = state.kind === "IN_PROGRESS" ? c.inProgressRecheckDays : c.unknownRecheckDays;
      if (answeredSinceLast) return at(addDays(jstDate(answerAt!), days));
      return at(addDays(lastDay ?? jstDate(a.createdAt), c.unansweredRecheckDays));
    }
    case "PARTNER_CANCELLED":
    case "AMOUNT_PENDING": {
      const base = answeredSinceLast ? answerAt! : (last ?? a.outcomeConfirmedAt ?? a.createdAt);
      return at(addDays(jstDate(base), c.unansweredRecheckDays));
    }
  }
}

export const trackingSelect = {
  createdAt: true,
  outcomeStatus: true,
  progressStatus: true,
  rewardStatus: true,
  rewardAmount: true,
  duplicateStatus: true,
  needsReview: true,
  advertiserProgress: true,
  advertiserProgressAt: true,
  advertiserScheduledDate: true,
  partnerProgress: true,
  partnerProgressAt: true,
  partnerScheduledDate: true,
  checkCount: true,
  lastCheckAt: true,
  checksStoppedAt: true,
  outcomeConfirmedAt: true,
  payoutRequestId: true,
  case: {
    select: {
      rewardType: true,
      progressCheckDays: true,
      unansweredRecheckDays: true,
      inProgressRecheckDays: true,
      unknownRecheckDays: true,
      maxRechecks: true,
    },
  },
} as const;

/**
 * 申込の状態が変わった後に、次の確認日時を決め直す。自動通知を止めている(長期未確定・運営が停止)申込は
 * そのまま。resumeLongUnanswered なら、長期未回答で止めていた通知を再開する(新しい回答があったとき)。
 */
export async function refreshTracking(applicationId: string, opts: { resumeLongUnanswered?: boolean } = {}): Promise<void> {
  const a = await prisma.application.findUnique({
    where: { id: applicationId },
    select: { ...trackingSelect, checksStoppedReason: true },
  });
  if (!a) return;
  const resume = opts.resumeLongUnanswered && a.checksStoppedAt && a.checksStoppedReason === "LONG_UNANSWERED";
  const stopped = a.checksStoppedAt !== null && !resume;
  const next = stopped ? null : computeNextCheck(a);
  await prisma.application.update({
    where: { id: applicationId },
    data: {
      nextCheckAt: next,
      ...(resume ? { checksStoppedAt: null, checksStoppedReason: "" } : {}),
    },
  });
}

/** 今その立場で回答できる進捗の選択肢 */
export function allowedAnswers(
  a: Pick<
    Application,
    "outcomeStatus" | "progressStatus" | "rewardStatus" | "duplicateStatus" | "needsReview" | "payoutRequestId"
  >,
  party: "ADVERTISER" | "PARTNER",
): ProgressAnswer[] {
  if (a.needsReview || a.duplicateStatus === "CANDIDATE" || a.duplicateStatus === "CONFIRMED") return [];
  if (a.rewardStatus === "PAID" || a.payoutRequestId) return [];
  switch (a.outcomeStatus) {
    case "NOT_REPORTED":
      if (a.progressStatus === "INELIGIBLE") return [];
      return party === "ADVERTISER"
        ? ["OUTCOME_OCCURRED", "SCHEDULED", "IN_PROGRESS", "CANCELLED"]
        : ["OUTCOME_OCCURRED", "SCHEDULED", "IN_PROGRESS", "CANCELLED", "UNKNOWN"];
    case "AWAITING_ADVERTISER":
      // 広告主: 承認(成果発生済み)または承認しない。パートナー: 自分の成果報告を取り下げてキャンセルを報告
      return party === "ADVERTISER" ? ["OUTCOME_OCCURRED", "CANCELLED"] : ["CANCELLED"];
    case "APPROVED":
    case "DEEMED_APPROVED":
      // 確定後にパートナーがキャンセルを報告したら要確認
      return party === "PARTNER" ? ["CANCELLED"] : [];
    case "REJECTED":
      // 成果未達の確定後にパートナーが成果を報告したら要確認
      return party === "PARTNER" ? ["OUTCOME_OCCURRED"] : [];
    default:
      return [];
  }
}

/** 進捗確認への回答をパートナーにお願いしているか(アプリを開いたときに表示する) */
export function needsPartnerAnswer(a: TrackingApplication, now: Date = new Date()): boolean {
  const kind = trackState(a).kind;
  // 成果確定後と、パートナーのキャンセル報告を広告主に確認している間は、パートナーに回答を求めない
  // (キャンセル報告の確認は広告主だけに送るため、その通知をパートナーへの再確認と数えない)
  if (kind === "DONE" || kind === "AMOUNT_PENDING" || kind === "PARTNER_CANCELLED") return false;
  // 最初の確認日より前は求めない。ただし確認をすでに送っていれば、日数に関係なく求める
  const firstCheck = at(addDays(jstDate(a.createdAt), a.case.progressCheckDays));
  if (a.lastCheckAt === null && now < firstCheck) return false;
  if (!a.partnerProgressAt) return true;
  return a.lastCheckAt !== null && a.partnerProgressAt < a.lastCheckAt;
}

/** 未回答期間(日): 最後の回答(なければ申込)からの日数。成果発生前の申込だけ */
export function unansweredDays(a: TrackingApplication, now: Date = new Date()): number | null {
  if (!isPhase1(a)) return null;
  const base = latestAnswerAt(a) ?? a.createdAt;
  return Math.max(0, Math.floor((now.getTime() - base.getTime()) / 86_400_000));
}

/** 管理画面・パートナー画面に出す進捗の状態 */
export function progressStateLabel(
  a: TrackingApplication & { checksStoppedReason?: string },
): { code: string; label: string } {
  if (a.needsReview) return { code: "NEEDS_REVIEW", label: "要確認" };
  if (a.duplicateStatus === "CANDIDATE") return { code: "DUPLICATE_CANDIDATE", label: "重複候補" };
  if (a.duplicateStatus === "CONFIRMED") return { code: "DUPLICATE", label: "重複(対象外)" };
  switch (a.outcomeStatus) {
    case "AWAITING_ADVERTISER":
      return { code: "AWAITING_ADVERTISER", label: "成果報告あり(広告主の確認待ち)" };
    case "APPROVED":
    case "DEEMED_APPROVED":
      return isAmountPending(a)
        ? { code: "AMOUNT_PENDING", label: "成果確定(報酬金額未確定)" }
        : { code: "CONFIRMED", label: "成果確定" };
    case "REJECTED":
      return { code: "REJECTED", label: "成果未達・否認" };
    case "VOIDED":
      return { code: "VOIDED", label: "取消" };
    default:
      break;
  }
  if (a.progressStatus === "INELIGIBLE") return { code: "INELIGIBLE", label: "対象外" };
  const longPending = a.checksStoppedAt !== null && a.checksStoppedReason === "LONG_UNANSWERED" ? "・長期未確定" : "";
  const s = phase1State(a);
  switch (s.kind) {
    case "SCHEDULED": {
      const [, m, d] = s.date.split("-").map(Number);
      return { code: "SCHEDULED", label: `実施予定日確定(${m}/${d})${longPending}` };
    }
    case "IN_PROGRESS":
      return { code: "IN_PROGRESS", label: `日程調整中・進行中${longPending}` };
    case "UNKNOWN":
      return { code: "UNKNOWN", label: `状況不明(パートナー)${longPending}` };
    case "PARTNER_CANCELLED":
      return { code: "PARTNER_CANCELLED", label: `キャンセル報告あり(広告主の確認待ち)${longPending}` };
    default:
      return a.checkCount > 0
        ? { code: "UNANSWERED", label: `未回答${longPending}` }
        : { code: "BEFORE_CHECK", label: "進捗確認前" };
  }
}
