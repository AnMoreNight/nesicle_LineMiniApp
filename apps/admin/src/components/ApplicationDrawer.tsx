"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  ADJUSTMENT_STATUS_LABEL_JA,
  ADJUSTMENT_TYPE_LABEL_JA,
  DUPLICATE_STATUS_LABEL_JA,
  OUTCOME_STATUS_LABEL_JA,
  PROGRESS_ANSWER_LABEL_JA,
  PROGRESS_STATUS_LABEL_JA,
  advertiserPaymentDueDate,
  closingMonthOf,
  describeReward,
  formatInquiryNumber,
  formatRateBp,
  percentageReward,
  type ProgressAnswer,
  type ProgressStatus,
} from "@nesicle/shared";
import { api, ApiError } from "@/lib/api";
import { formatDate, formatDateTime, formatYen, formatYmd, toDatetimeLocal, todayJst } from "@/lib/format";
import { progressStateTone } from "@/lib/progressState";
import { Button, Field, Input, Select, Textarea } from "@/components/ui";
import { OutcomeStatusBadge, RewardStatusBadge, ToneBadge } from "@/components/StatusBadge";
import type {
  ApplicationEventItem,
  ApplicationListItem,
  ApplicationUpdateInput,
  OutcomeRequestResult,
  RewardAdjustmentItem,
} from "@/types/admin";

type A = ApplicationListItem;
type OnUpdated = (updated: A) => void;
type Party = "ADVERTISER" | "PARTNER";

// 「契約成立」は成果の承認(広告主の承認・みなし承認)で自動的に設定されるため、手動では選べない
const PROGRESS_OPTIONS: ProgressStatus[] = ["APPLIED", "INTERVIEWING", "INELIGIBLE"];

// メールを送れなかったとき。承認期限(自動のみなし承認)は設定されないため、電話等で依頼したら期限を設定してもらう。
const NOT_SENT_REASON: Record<string, string> = {
  NO_COMPANY_EMAIL: "掲載企業の担当者メールが未登録のため、メールを送れませんでした。掲載企業の画面で登録するか、電話等でご連絡ください。",
  MAIL_NOT_CONFIGURED:
    "メール送信(Amazon SES)が設定されていないため、メールは送られていません。電話等で確認を依頼し、「電話等で依頼した(承認期限を設定)」を押してください。",
  SEND_FAILED: "メールの送信に失敗しました。時間をおいて再度お試しいただくか、電話等でご連絡ください。",
};

const ACTOR_LABEL: Record<ApplicationEventItem["actor"], string> = {
  PARTNER: "パートナー",
  ADVERTISER: "広告主",
  ADMIN: "運営",
  SYSTEM: "自動",
};

const SETTLED_VIA_LABEL: Record<string, string> = { PAID: "支払済み", OFFSET: "支払と相殺", RETURNED: "返還を受けた" };

/** ISO日時 → 日本時間の日付 (YYYY-MM-DD) */
function jstYmd(iso: string): string {
  return new Date(new Date(iso).getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

const isPaid = (a: A) => a.rewardStatus === "PAID" || a.payoutRequestId !== null;
const isConfirmed = (a: A) => a.outcomeStatus === "APPROVED" || a.outcomeStatus === "DEEMED_APPROVED";
const isOpenOutcome = (a: A) => a.outcomeStatus === "NOT_REPORTED" || a.outcomeStatus === "AWAITING_ADVERTISER";

/** 算定対象の表示("仲介手数料(税別)") */
function baseText(a: A): string {
  const tax = a.case.rewardBaseTaxMode === "TAX_INCLUDED" ? "（税込）" : a.case.rewardBaseTaxMode === "TAX_EXCLUDED" ? "（税別）" : "";
  return `${a.case.rewardBaseLabel || "算定対象の金額"}${tax}`;
}

/** 運営が代わりに記録できる回答(API の allowedAnswers と同じ考え方。要確認・重複候補は先に判断してもらう) */
function adminAnswers(a: A, party: Party): ProgressAnswer[] {
  if (a.needsReview || a.duplicateStatus === "CANDIDATE" || a.duplicateStatus === "CONFIRMED" || isPaid(a)) return [];
  if (a.outcomeStatus === "NOT_REPORTED") {
    if (a.progressStatus === "INELIGIBLE") return [];
    return party === "ADVERTISER"
      ? ["OUTCOME_OCCURRED", "SCHEDULED", "IN_PROGRESS", "CANCELLED"]
      : ["OUTCOME_OCCURRED", "SCHEDULED", "IN_PROGRESS", "CANCELLED", "UNKNOWN"];
  }
  if (a.outcomeStatus === "AWAITING_ADVERTISER") return party === "ADVERTISER" ? ["OUTCOME_OCCURRED", "CANCELLED"] : ["CANCELLED"];
  return [];
}

// ---- 共通の部品 ----

function useRunner(onUpdated: OnUpdated) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  async function run(action: () => Promise<A>, done?: string): Promise<boolean> {
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const updated = await action();
      onUpdated(updated);
      if (done) setNotice(done);
      return true;
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "更新に失敗しました。");
      return false;
    } finally {
      setBusy(false);
    }
  }
  function clear() {
    setError(null);
    setNotice(null);
  }
  return { busy, setBusy, error, setError, notice, setNotice, run, clear };
}

function Section({ title, right, children }: { title: string; right?: ReactNode; children: ReactNode }) {
  return (
    <section className="mb-4 space-y-3 rounded-lg border border-border p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-ink">{title}</h3>
        {right}
      </div>
      {children}
    </section>
  );
}

function Messages({ notice, error }: { notice: string | null; error: string | null }) {
  return (
    <>
      {notice ? <p className="rounded-sm bg-success-soft px-3 py-2 text-xs text-success">{notice}</p> : null}
      {error ? <p className="rounded-sm bg-danger-soft px-3 py-2 text-xs text-danger">{error}</p> : null}
    </>
  );
}

function Row({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex items-start justify-between gap-4 border-b border-border py-1.5 last:border-0">
      <dt className="shrink-0 text-ink-muted">{label}</dt>
      <dd className="text-right font-medium text-ink">{value}</dd>
    </div>
  );
}

function TextButton({
  children,
  onClick,
  disabled,
  tone = "primary",
}: {
  children: ReactNode;
  onClick: () => void;
  disabled?: boolean;
  tone?: "primary" | "danger" | "muted";
}) {
  const color = tone === "danger" ? "text-danger" : tone === "muted" ? "text-ink-muted hover:text-ink" : "text-primary hover:text-primary-hover";
  return (
    <button type="button" className={`text-xs underline ${color}`} onClick={onClick} disabled={disabled}>
      {children}
    </button>
  );
}

function FormBox({ children }: { children: ReactNode }) {
  return <div className="space-y-3 rounded-sm bg-surface-muted p-3">{children}</div>;
}

// ---- 要確認(広告主とパートナーの報告が食い違う) ----

function ReviewBanner({ a, onUpdated }: { a: A; onUpdated: OnUpdated }) {
  const r = useRunner(onUpdated);
  const [note, setNote] = useState("");
  useEffect(() => {
    setNote("");
    r.clear();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a.id]);

  if (!a.needsReview) {
    return r.notice ? (
      <div className="mb-4">
        <Messages notice={r.notice} error={null} />
      </div>
    ) : null;
  }
  const rejected = a.outcomeStatus === "REJECTED";
  const confirmed = isConfirmed(a);
  const resolveLabel = rejected ? "否認・成果未達で確定する" : confirmed ? "確定のまま解除する" : "要確認を解除する";
  const hint = rejected
    ? "成果を認める場合は「確認をやり直す」で確認待ちに戻してから、「成果の確認」で承認を記録してください。"
    : confirmed
      ? "成果を認めない場合は、「成果の確認」の「成果を取り消す」を使ってください(パートナーに通知します)。"
      : "「成果の確認」で承認または否認を記録すると、要確認も解除されます。";

  return (
    <section className="mb-4 space-y-2 rounded-lg border border-danger bg-danger-soft p-4">
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-danger">要確認</h3>
        {a.needsReviewAt ? <span className="text-xs text-danger">{formatDateTime(a.needsReviewAt)}</span> : null}
      </div>
      <p className="text-sm text-ink">{a.needsReviewReason || "広告主とパートナーの報告が食い違っています。"}</p>
      <p className="text-xs text-ink-muted">
        自動のみなし承認・進捗確認の通知・支払は止まっています。広告主・パートナーに確認のうえ、対応を選んでください。
      </p>
      <Input
        placeholder="確認した内容のメモ(任意。履歴に残ります)"
        maxLength={500}
        value={note}
        onChange={(e) => setNote(e.target.value)}
        className="w-full"
      />
      <div className="flex flex-wrap gap-2">
        <Button
          disabled={r.busy}
          onClick={() => {
            if (rejected && !window.confirm("否認・成果未達で確定しますか?パートナーに、成果の対象外になったことを通知します。")) return;
            void r.run(() => api.post<A>(`/api/admin/applications/${a.id}/review/resolve`, { note }), "要確認を解除しました。");
          }}
        >
          {resolveLabel}
        </Button>
        {!isPaid(a) ? (
          <Button
            variant="secondary"
            disabled={r.busy}
            onClick={() => {
              if (!window.confirm("成果の確認結果を取り消して、確認をやり直しますか?(パートナーには通知しません)")) return;
              void r.run(
                () => api.post<A>(`/api/admin/applications/${a.id}/outcome/reset`),
                "確認結果を取り消しました。確認をやり直してください。",
              );
            }}
          >
            確認をやり直す
          </Button>
        ) : null}
      </div>
      <p className="text-xs text-ink-muted">{hint}</p>
      <Messages notice={r.notice} error={r.error} />
    </section>
  );
}

// ---- 重複申込(同じ案件で電話番号またはメールアドレスが同じ。最初の有効な申込を優先) ----

function DuplicatePanel({ a, onUpdated }: { a: A; onUpdated: OnUpdated }) {
  const r = useRunner(onUpdated);
  useEffect(() => {
    r.clear();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a.id]);

  const status = a.duplicateStatus;
  const other = a.duplicateOf;
  if (!status || (status === "DISMISSED" && !other)) {
    return r.notice ? (
      <div className="mb-4">
        <Messages notice={r.notice} error={null} />
      </div>
    ) : null;
  }

  function act(action: "CONFIRM" | "DISMISS" | "PREFER_THIS" | "UNDO", message: string, done: string) {
    if (!window.confirm(message)) return;
    void r.run(() => api.post<A>(`/api/admin/applications/${a.id}/duplicate`, { action }), done);
  }

  const otherLabel = status === "CONFIRMED" ? "優先した申込" : "先の申込";
  const compare: [string, ReactNode, ReactNode][] = other
    ? [
        ["お問い合わせ番号", formatInquiryNumber(a.applicant.inquiryNumber, a.inquirySeq), other.inquiryNumber],
        ["申込者", a.applicant.fullName, other.applicantName],
        ["電話番号", a.applicant.phone || "-", other.phone || "-"],
        ["メール", a.applicant.email || "-", other.email || "-"],
        ["紹介者", a.referralLink.referrer.displayName, other.referrerName],
        ["申込日時", formatDateTime(a.createdAt), formatDateTime(other.createdAt)],
        [
          "状況",
          `${PROGRESS_STATUS_LABEL_JA[a.progressStatus]}・${OUTCOME_STATUS_LABEL_JA[a.outcomeStatus]}`,
          `${PROGRESS_STATUS_LABEL_JA[other.progressStatus]}・${OUTCOME_STATUS_LABEL_JA[other.outcomeStatus]}`,
        ],
      ]
    : [];

  return (
    <section
      className={`mb-4 space-y-2 rounded-lg border p-4 ${status === "CANDIDATE" ? "border-warning bg-warning-soft" : "border-border"}`}
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-ink">重複申込の確認</h3>
        <ToneBadge
          label={DUPLICATE_STATUS_LABEL_JA[status]}
          tone={status === "CANDIDATE" ? "warning" : status === "CONFIRMED" ? "danger" : "neutral"}
        />
      </div>
      <p className="text-xs leading-relaxed text-ink-muted">
        {status === "CANDIDATE"
          ? "同じ案件で、電話番号またはメールアドレスが同じ申込があります。原則として最初の有効な申込を優先します。判定するまで、成果の自動確定(みなし承認)と支払は行いません。"
          : status === "CONFIRMED"
            ? "重複申込として対象外にしました。誤って判定した場合は、判定を取り消して対象に戻せます。"
            : "重複ではないと判定しました。"}
      </p>
      {other ? (
        <table className="w-full rounded-sm bg-surface text-xs">
          <thead>
            <tr className="text-left text-ink-muted">
              <th className="px-2 py-1 font-medium"></th>
              <th className="px-2 py-1 font-medium">この申込</th>
              <th className="px-2 py-1 font-medium">{otherLabel}</th>
            </tr>
          </thead>
          <tbody>
            {compare.map(([label, mine, theirs]) => (
              <tr key={label} className="border-t border-border">
                <td className="whitespace-nowrap px-2 py-1 text-ink-muted">{label}</td>
                <td className="px-2 py-1 text-ink">{mine}</td>
                <td className="px-2 py-1 text-ink">{theirs}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      <div className="flex flex-wrap gap-2">
        {status === "CANDIDATE" ? (
          <>
            <Button
              variant="danger"
              disabled={r.busy}
              onClick={() =>
                act("CONFIRM", "この申込を重複として対象外にしますか?パートナーに通知します。", "重複として対象外にしました。")
              }
            >
              重複として対象外にする
            </Button>
            <Button
              variant="secondary"
              disabled={r.busy}
              onClick={() =>
                act(
                  "DISMISS",
                  "重複ではないと判定しますか?この申込は通常どおり進捗の確認・成果の確定の対象になります。",
                  "重複ではないと判定しました。",
                )
              }
            >
              重複ではない
            </Button>
            {other ? (
              <Button
                variant="secondary"
                disabled={r.busy}
                onClick={() =>
                  act(
                    "PREFER_THIS",
                    `先の申込(${other.inquiryNumber})を重複として対象外にし、この申込を有効にしますか?先の申込のパートナーに通知します。`,
                    "この申込を優先し、先の申込を対象外にしました。",
                  )
                }
              >
                こちらを優先する
              </Button>
            ) : null}
          </>
        ) : status === "CONFIRMED" ? (
          <Button
            variant="secondary"
            disabled={r.busy}
            onClick={() =>
              act("UNDO", "重複の判定を取り消して、この申込を対象に戻しますか?パートナーに通知します。", "判定を取り消し、対象に戻しました。")
            }
          >
            判定を取り消す(対象に戻す)
          </Button>
        ) : (
          <TextButton
            tone="danger"
            disabled={r.busy}
            onClick={() =>
              act("CONFIRM", "この申込を重複として対象外にしますか?パートナーに通知します。", "重複として対象外にしました。")
            }
          >
            重複として対象外にする
          </TextButton>
        )}
      </div>
      <Messages notice={r.notice} error={r.error} />
    </section>
  );
}

// ---- 進捗(成果発生前の両者の回答・自動通知) ----

function answerSummary(
  answer: ProgressAnswer | null,
  at: string | null,
  scheduledDate: string | null,
  reason: string,
  outcomeDate: string | null,
) {
  if (!answer) return <span className="text-ink-muted">未回答</span>;
  return (
    <span>
      {PROGRESS_ANSWER_LABEL_JA[answer]}
      {answer === "SCHEDULED" && scheduledDate ? `(${formatYmd(scheduledDate)})` : ""}
      {answer === "OUTCOME_OCCURRED" && outcomeDate ? `(成果発生日 ${formatYmd(outcomeDate)})` : ""}
      {answer === "CANCELLED" && reason ? <span className="block text-xs text-ink-muted">理由: {reason}</span> : null}
      {at ? <span className="block text-xs font-normal text-ink-muted">{formatDateTime(at)}</span> : null}
    </span>
  );
}

function answerHint(a: A, party: Party, answer: ProgressAnswer | ""): string {
  switch (answer) {
    case "OUTCOME_OCCURRED":
      return party === "ADVERTISER"
        ? "広告主の承認として記録し、成果が確定します。パートナーに通知します。"
        : "パートナーの成果報告として記録し、広告主に確認を依頼するメールを送ります(送れたら承認期限を設定)。";
    case "CANCELLED":
      return party === "ADVERTISER"
        ? "否認・成果未達として確定し、パートナーに理由を通知します。"
        : `広告主にキャンセル報告の確認メールを送ります。${
            a.outcomeStatus === "AWAITING_ADVERTISER" ? "パートナーの成果報告は取り下げになります。" : ""
          }`;
    case "SCHEDULED":
      return "実施予定日の翌日に、進捗を確認します。";
    case "IN_PROGRESS":
      return `${a.case.inProgressRecheckDays}日後に、進捗を再確認します。`;
    case "UNKNOWN":
      return `${a.case.unknownRecheckDays}日後に、進捗を再確認します。`;
    default:
      return "";
  }
}

function ProgressSection({ a, onUpdated }: { a: A; onUpdated: OnUpdated }) {
  const r = useRunner(onUpdated);
  const [open, setOpen] = useState(false);
  const [party, setParty] = useState<Party>("ADVERTISER");
  const [answer, setAnswer] = useState<ProgressAnswer | "">("");
  const [date, setDate] = useState("");
  const [reason, setReason] = useState("");
  const [baseAmount, setBaseAmount] = useState("");
  useEffect(() => {
    setOpen(false);
    r.clear();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a.id]);

  const percentage = a.case.rewardType === "PERCENTAGE";
  const answers = adminAnswers(a, party);
  const canRecord = adminAnswers(a, "ADVERTISER").length > 0 || adminAnswers(a, "PARTNER").length > 0;
  const stopped = a.checksStoppedAt !== null;
  const today = todayJst();
  const needsDate = answer === "OUTCOME_OCCURRED" || answer === "SCHEDULED";
  const valid =
    answer !== "" && (!needsDate || date !== "") && (answer !== "CANCELLED" || reason.trim() !== "");

  function start() {
    const p: Party = adminAnswers(a, "ADVERTISER").length > 0 ? "ADVERTISER" : "PARTNER";
    setParty(p);
    setAnswer("");
    setDate("");
    setReason("");
    setBaseAmount("");
    setOpen(true);
    r.clear();
  }

  async function submit() {
    if (!valid) return;
    const ok = await r.run(
      () =>
        api.post<A>(`/api/admin/applications/${a.id}/progress`, {
          party,
          answer,
          date: needsDate ? date : undefined,
          reason: answer === "CANCELLED" ? reason : undefined,
          baseAmount:
            percentage && party === "ADVERTISER" && answer === "OUTCOME_OCCURRED" && baseAmount.trim() !== ""
              ? Number(baseAmount)
              : undefined,
        }),
      "回答を記録しました。",
    );
    if (ok) setOpen(false);
  }

  const scheduled = [
    a.advertiserScheduledDate ? `広告主 ${formatYmd(a.advertiserScheduledDate)}` : null,
    a.partnerScheduledDate ? `パートナー ${formatYmd(a.partnerScheduledDate)}` : null,
  ].filter(Boolean);
  const stopReason = a.checksStoppedReason === "LONG_UNANSWERED" ? "長期未確定" : "運営が停止";

  return (
    <Section title="進捗" right={<ToneBadge label={a.progressState.label} tone={progressStateTone(a)} />}>
      <dl className="space-y-1 text-sm">
        <Row
          label="広告主の回答"
          value={answerSummary(a.advertiserProgress, a.advertiserProgressAt, a.advertiserScheduledDate, a.advertiserReason, a.outcomeDate)}
        />
        <Row
          label="パートナーの回答"
          value={answerSummary(a.partnerProgress, a.partnerProgressAt, a.partnerScheduledDate, a.partnerReason, a.referrerOutcomeDate)}
        />
        {scheduled.length ? <Row label="実施予定日" value={scheduled.join(" / ")} /> : null}
        <Row label="次回の確認" value={a.nextCheckAt ? formatDateTime(a.nextCheckAt) : "-"} />
        <Row
          label="通知回数"
          value={
            <span>
              {a.checkCount}回
              {a.unansweredStreak > 0 ? (
                <span className="block text-xs font-normal text-ink-muted">
                  回答のないまま {a.unansweredStreak}回(再通知の上限 {a.case.maxRechecks}回)
                </span>
              ) : null}
            </span>
          }
        />
        {/* lastCheckAt は次の確認日の基準にも使う(金額未確定の承認時など)ため、実際に送った回数があるときだけ出す */}
        {a.lastCheckAt && a.checkCount > 0 ? <Row label="最終通知" value={formatDateTime(a.lastCheckAt)} /> : null}
        {a.unansweredDays !== null ? <Row label="未回答期間" value={`${a.unansweredDays}日`} /> : null}
        <Row
          label="自動通知"
          value={
            stopped ? (
              <span className="text-warning">
                停止中({stopReason})
                <span className="block text-xs font-normal text-ink-muted">{formatDateTime(a.checksStoppedAt)}</span>
              </span>
            ) : a.nextCheckAt ? (
              "送信予定あり"
            ) : (
              <span className="text-ink-muted">なし</span>
            )
          }
        />
      </dl>

      <Messages notice={r.notice} error={r.error} />

      {!open ? (
        <div className="flex flex-wrap items-center gap-3">
          {canRecord ? (
            <Button variant="secondary" onClick={start} disabled={r.busy}>
              回答を代わりに記録
            </Button>
          ) : null}
          {stopped ? (
            <TextButton
              disabled={r.busy}
              onClick={() =>
                void r.run(
                  () => api.post<A>(`/api/admin/applications/${a.id}/checks`, { stop: false }),
                  "自動通知を再開しました。",
                )
              }
            >
              自動通知を再開
            </TextButton>
          ) : a.nextCheckAt ? (
            <TextButton
              tone="muted"
              disabled={r.busy}
              onClick={() => {
                if (!window.confirm("この申込の自動通知(進捗確認・再通知)を止めますか?")) return;
                void r.run(() => api.post<A>(`/api/admin/applications/${a.id}/checks`, { stop: true }), "自動通知を止めました。");
              }}
            >
              自動通知を止める
            </TextButton>
          ) : null}
        </div>
      ) : (
        <FormBox>
          <p className="text-xs text-ink-muted">広告主・パートナーから電話やメールで連絡を受けたときに、代わりに記録します。</p>
          <div className="flex gap-4 text-sm text-ink">
            {(["ADVERTISER", "PARTNER"] as Party[]).map((p) => (
              <label key={p} className={`flex items-center gap-1.5 ${adminAnswers(a, p).length ? "" : "opacity-50"}`}>
                <input
                  type="radio"
                  name="progress-party"
                  checked={party === p}
                  disabled={adminAnswers(a, p).length === 0}
                  onChange={() => {
                    setParty(p);
                    setAnswer("");
                  }}
                />
                {p === "ADVERTISER" ? "広告主" : "パートナー"}
              </label>
            ))}
          </div>
          <Field label="回答">
            <Select value={answer} onChange={(e) => setAnswer(e.target.value as ProgressAnswer | "")}>
              <option value="">選択してください</option>
              {answers.map((ans) => (
                <option key={ans} value={ans}>
                  {PROGRESS_ANSWER_LABEL_JA[ans]}
                </option>
              ))}
            </Select>
          </Field>
          {needsDate ? (
            <Field label={answer === "SCHEDULED" ? "実施予定日" : "成果発生日"}>
              <Input
                type="date"
                value={date}
                min={answer === "SCHEDULED" ? today : jstYmd(a.createdAt)}
                max={answer === "SCHEDULED" ? undefined : today}
                onChange={(e) => setDate(e.target.value)}
              />
            </Field>
          ) : null}
          {answer === "CANCELLED" ? (
            <Field label="理由" hint="パートナーにも表示されます">
              <Textarea rows={2} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
            </Field>
          ) : null}
          {percentage && party === "ADVERTISER" && answer === "OUTCOME_OCCURRED" ? (
            <Field label={`算定対象の金額（${baseText(a)}・円）`} hint="未入力なら「報酬金額未確定」になり、広告主に入力をお願いします">
              <Input type="number" min={0} value={baseAmount} onChange={(e) => setBaseAmount(e.target.value)} />
            </Field>
          ) : null}
          {answer ? <p className="text-xs text-ink-muted">{answerHint(a, party, answer)}</p> : null}
          <div className="flex gap-2">
            <Button onClick={() => void submit()} disabled={r.busy || !valid}>
              {r.busy ? "保存中..." : "記録する"}
            </Button>
            <Button variant="secondary" onClick={() => setOpen(false)} disabled={r.busy}>
              やめる
            </Button>
          </div>
        </FormBox>
      )}
    </Section>
  );
}

// ---- 成果の確認(広告主向け利用規約 第7条第2項) ----

function OutcomeSection({ a, onUpdated }: { a: A; onUpdated: OnUpdated }) {
  const r = useRunner(onUpdated);
  const [mode, setMode] = useState<"none" | "approve" | "reject" | "date" | "base" | "void">("none");
  const [outcomeDate, setOutcomeDate] = useState("");
  const [respondedAt, setRespondedAt] = useState("");
  const [reason, setReason] = useState("");
  const [baseAmount, setBaseAmount] = useState("");

  useEffect(() => {
    setMode("none");
    r.clear();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a.id]);

  const open = isOpenOutcome(a) && a.progressStatus !== "INELIGIBLE";
  const confirmed = isConfirmed(a);
  const paid = isPaid(a);
  const percentage = a.case.rewardType === "PERCENTAGE";
  const rateBp = a.rewardRateBpApplied ?? a.case.rewardRateBp ?? 0;
  const deadlinePassed = a.approvalDeadline !== null && a.approvalDeadline.slice(0, 10) < todayJst();
  const companyEmail = a.case.company.contactEmail.trim();
  const basePreview = baseAmount.trim() !== "" && rateBp > 0 ? percentageReward(Number(baseAmount), rateBp) : null;

  function begin(next: typeof mode) {
    r.clear();
    setMode(next);
    if (next === "approve") {
      setOutcomeDate(a.outcomeDate?.slice(0, 10) ?? a.referrerOutcomeDate?.slice(0, 10) ?? todayJst());
      setRespondedAt(toDatetimeLocal(new Date()));
      setBaseAmount(a.rewardBaseAmount !== null ? String(a.rewardBaseAmount) : "");
    }
    if (next === "reject" || next === "void") {
      setReason("");
      setRespondedAt(toDatetimeLocal(new Date()));
    }
    if (next === "date") setOutcomeDate(a.outcomeDate?.slice(0, 10) ?? "");
    if (next === "base") setBaseAmount(a.rewardBaseAmount !== null ? String(a.rewardBaseAmount) : "");
  }

  async function submit(action: () => Promise<A>, done: string) {
    const ok = await r.run(action, done);
    if (ok) setMode("none");
  }

  async function requestConfirmation() {
    r.setBusy(true);
    r.clear();
    try {
      const res = await api.post<OutcomeRequestResult>(`/api/admin/applications/${a.id}/outcome/request`);
      onUpdated(res.application);
      if (res.result.sent) r.setNotice(`${companyEmail} に確認を依頼するメールを送りました。`);
      else r.setError(NOT_SENT_REASON[res.result.reason] ?? "メールを送れませんでした。");
    } catch (err) {
      r.setError(err instanceof ApiError ? err.message : "送信に失敗しました。");
    } finally {
      r.setBusy(false);
    }
  }

  const advertiserAnswer = (() => {
    if (a.outcomeStatus === "DEEMED_APPROVED") return <span>回答なし(期限経過によりみなし承認)</span>;
    if (!a.advertiserRespondedAt) return <span className="text-ink-muted">未回答</span>;
    const via = a.advertiserResponseVia === "page" ? "成果確認ページ" : a.advertiserResponseVia === "admin" ? "運営が記録" : "";
    const label = a.outcomeStatus === "REJECTED" ? "否認" : a.outcomeStatus === "VOIDED" ? "承認(のちに取消)" : "承認";
    return (
      <span>
        {label}
        <span className="block text-xs font-normal text-ink-muted">
          {formatDateTime(a.advertiserRespondedAt)}
          {via ? `・${via}` : ""}
        </span>
      </span>
    );
  })();

  return (
    <Section title="成果の確認" right={<OutcomeStatusBadge status={a.outcomeStatus} />}>
      <dl className="space-y-1 text-sm">
        <Row
          label="パートナーの報告"
          value={
            a.referrerReportedAt ? (
              <span>
                報告済み
                <span className="block text-xs font-normal text-ink-muted">{formatDateTime(a.referrerReportedAt)}</span>
                {a.referrerOutcomeDate ? (
                  <span className="block text-xs font-normal text-ink-muted">申告の成果発生日 {formatYmd(a.referrerOutcomeDate)}</span>
                ) : null}
              </span>
            ) : (
              <span className="text-ink-muted">未報告(任意)</span>
            )
          }
        />
        <Row label="広告主の回答" value={advertiserAnswer} />
        {a.outcomeStatus === "AWAITING_ADVERTISER" ? (
          <Row
            label="承認期限"
            value={
              a.approvalDeadline ? (
                <span className={deadlinePassed ? "text-danger" : ""}>
                  {formatYmd(a.approvalDeadline)}
                  {deadlinePassed ? "(経過・まもなくみなし承認)" : ""}
                </span>
              ) : (
                <span className="text-warning">未設定(広告主にまだ知らせていません。自動ではみなし承認になりません)</span>
              )
            }
          />
        ) : null}
        <Row
          label="成果発生日"
          value={
            a.outcomeDate ? (
              <span>
                {formatYmd(a.outcomeDate)}
                {a.dateMismatch ? (
                  <span className="block text-xs font-normal text-warning">
                    パートナーの申告({formatYmd(a.referrerOutcomeDate)})と異なります。広告主の日付を優先しています
                  </span>
                ) : null}
              </span>
            ) : confirmed && a.rewardStatus === "CONFIRMED" ? (
              <span className="text-danger">未設定(支払予定に入りません)</span>
            ) : (
              "-"
            )
          }
        />
        {a.outcomeConfirmedAt ? <Row label="成果確定日時" value={formatDateTime(a.outcomeConfirmedAt)} /> : null}
        {(a.outcomeStatus === "REJECTED" || a.outcomeStatus === "VOIDED") && a.ineligibleReason ? (
          <Row label="理由" value={a.ineligibleReason} />
        ) : null}
        {percentage ? (
          <>
            <Row label="報酬の決め方" value={describeReward(a.case)} />
            <Row
              label="算定対象の金額"
              value={a.rewardBaseAmount !== null ? formatYen(a.rewardBaseAmount) : <span className="text-ink-muted">未入力</span>}
            />
            {confirmed ? (
              <Row
                label="成果報酬"
                value={
                  a.rewardAmount !== null ? (
                    `${formatYen(a.rewardAmount)}(${formatRateBp(rateBp)}%)`
                  ) : (
                    <span className="text-warning">報酬金額未確定</span>
                  )
                }
              />
            ) : null}
          </>
        ) : null}
        <Row
          label="確認依頼メール"
          value={
            a.advertiserNotifiedAt ? (
              <span>
                送信済み
                <span className="block text-xs font-normal text-ink-muted">{formatDateTime(a.advertiserNotifiedAt)}</span>
              </span>
            ) : (
              <span className="text-ink-muted">未送信</span>
            )
          }
        />
        <Row label="送信先" value={companyEmail ? companyEmail : <span className="text-danger">掲載企業の担当者メールが未登録</span>} />
        {a.advertiserOutcomeUrl ? (
          <Row
            label="成果確認ページ"
            value={
              <a href={a.advertiserOutcomeUrl} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                開く
              </a>
            }
          />
        ) : null}
      </dl>

      <Messages notice={r.notice} error={r.error} />

      {open && mode === "none" ? (
        <div className="space-y-2">
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              onClick={() => void requestConfirmation()}
              disabled={r.busy || !companyEmail}
              title={companyEmail ? undefined : "掲載企業の担当者メールを登録すると送れます"}
            >
              {a.advertiserNotifiedAt ? "確認依頼メールを再送" : "広告主に確認を依頼(メール)"}
            </Button>
            <Button onClick={() => begin("approve")} disabled={r.busy}>
              承認を記録
            </Button>
            <Button variant="danger" onClick={() => begin("reject")} disabled={r.busy}>
              否認を記録
            </Button>
          </div>
          {/* パートナーの報告があり、まだ広告主に知らせられていない(期限なし)とき: 電話等で依頼したら期限を設定する */}
          {a.outcomeStatus === "AWAITING_ADVERTISER" && !a.approvalDeadline ? (
            <TextButton
              disabled={r.busy}
              onClick={() => {
                if (
                  !window.confirm(
                    `電話等で広告主に成果の確認を依頼しましたか?\n今日から${a.case.approvalDays}日後を承認期限に設定します。この日までに回答がなければ、みなし承認になります。`,
                  )
                )
                  return;
                void r.run(() => api.post<A>(`/api/admin/applications/${a.id}/outcome/start-deadline`), "承認期限を設定しました。");
              }}
            >
              電話等で依頼した(承認期限を設定)
            </TextButton>
          ) : null}
        </div>
      ) : null}

      {mode === "approve" ? (
        <FormBox>
          <p className="text-xs text-ink-muted">広告主から電話・メール等で成果の承認を受けたときに記録します。パートナーに通知します。</p>
          <Field label="成果発生日" hint="広告主の日付を優先します">
            <Input
              type="date"
              value={outcomeDate}
              min={jstYmd(a.createdAt)}
              max={todayJst()}
              onChange={(e) => setOutcomeDate(e.target.value)}
            />
          </Field>
          {percentage ? (
            <Field label={`算定対象の金額（${baseText(a)}・円）`} hint="未入力のまま承認すると「報酬金額未確定」になり、広告主に入力をお願いします">
              <Input type="number" min={0} value={baseAmount} onChange={(e) => setBaseAmount(e.target.value)} />
            </Field>
          ) : null}
          {percentage && basePreview !== null ? (
            <p className="text-xs text-ink">
              成果報酬: {formatYen(basePreview)}({formatRateBp(rateBp)}%・1円未満切り捨て、税込)
            </p>
          ) : null}
          <Field label="広告主から連絡を受けた日時">
            <Input type="datetime-local" value={respondedAt} onChange={(e) => setRespondedAt(e.target.value)} />
          </Field>
          <div className="flex gap-2">
            <Button
              disabled={r.busy || !outcomeDate}
              onClick={() =>
                void submit(
                  () =>
                    api.post<A>(`/api/admin/applications/${a.id}/outcome/approve`, {
                      outcomeDate,
                      respondedAt: respondedAt ? new Date(respondedAt).toISOString() : undefined,
                      baseAmount: percentage && baseAmount.trim() !== "" ? Number(baseAmount) : undefined,
                    }),
                  "成果の承認を記録しました。パートナーに通知しました。",
                )
              }
            >
              {r.busy ? "保存中..." : "承認を記録する"}
            </Button>
            <Button variant="secondary" onClick={() => setMode("none")} disabled={r.busy}>
              やめる
            </Button>
          </div>
        </FormBox>
      ) : null}

      {mode === "reject" ? (
        <FormBox>
          <p className="text-xs text-ink-muted">否認・成果未達として確定します。理由はパートナーに通知し、アプリにも表示します。</p>
          <Field label="承認しない理由(必須)">
            <Textarea rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <Field label="広告主から連絡を受けた日時">
            <Input type="datetime-local" value={respondedAt} onChange={(e) => setRespondedAt(e.target.value)} />
          </Field>
          <div className="flex gap-2">
            <Button
              variant="danger"
              disabled={r.busy || !reason.trim()}
              onClick={() =>
                void submit(
                  () =>
                    api.post<A>(`/api/admin/applications/${a.id}/outcome/reject`, {
                      reason,
                      respondedAt: respondedAt ? new Date(respondedAt).toISOString() : undefined,
                    }),
                  "否認を記録しました。パートナーに通知しました。",
                )
              }
            >
              {r.busy ? "保存中..." : "否認を記録する"}
            </Button>
            <Button variant="secondary" onClick={() => setMode("none")} disabled={r.busy}>
              やめる
            </Button>
          </div>
        </FormBox>
      ) : null}

      {mode === "date" ? (
        <FormBox>
          <Field label="成果発生日" hint="月末締めの基準になります。締め月が変わる場合、広告主からの入金確認はやり直しになります">
            <Input
              type="date"
              value={outcomeDate}
              min={jstYmd(a.createdAt)}
              max={todayJst()}
              onChange={(e) => setOutcomeDate(e.target.value)}
            />
          </Field>
          <div className="flex gap-2">
            <Button
              disabled={r.busy || !outcomeDate}
              onClick={() =>
                void submit(
                  () => api.put<A>(`/api/admin/applications/${a.id}/outcome-date`, { outcomeDate }),
                  "成果発生日を保存しました。",
                )
              }
            >
              {r.busy ? "保存中..." : "保存"}
            </Button>
            <Button variant="secondary" onClick={() => setMode("none")} disabled={r.busy}>
              やめる
            </Button>
          </div>
        </FormBox>
      ) : null}

      {mode === "base" ? (
        <FormBox>
          <Field label={`算定対象の金額（${baseText(a)}・円）`} hint="広告主に代わって入力・訂正します。成果報酬を自動で計算します">
            <Input type="number" min={0} value={baseAmount} onChange={(e) => setBaseAmount(e.target.value)} />
          </Field>
          {basePreview !== null ? (
            <p className="text-xs text-ink">
              成果報酬: {formatYen(basePreview)}({formatRateBp(rateBp)}%・1円未満切り捨て、税込)
            </p>
          ) : null}
          <div className="flex gap-2">
            <Button
              disabled={r.busy || baseAmount.trim() === ""}
              onClick={() =>
                void submit(
                  () => api.put<A>(`/api/admin/applications/${a.id}/reward-base`, { baseAmount: Number(baseAmount) }),
                  "算定対象の金額を保存し、成果報酬を計算しました。",
                )
              }
            >
              {r.busy ? "保存中..." : "保存"}
            </Button>
            <Button variant="secondary" onClick={() => setMode("none")} disabled={r.busy}>
              やめる
            </Button>
          </div>
        </FormBox>
      ) : null}

      {mode === "void" ? (
        <FormBox>
          <p className="text-xs text-ink-muted">
            規約違反等で成果を取り消します(報酬は支払われません)。理由はパートナーに通知します。支払済みの報酬は「返還を記録」を使ってください。
          </p>
          <Field label="取り消す理由(必須)">
            <Textarea rows={3} maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          <div className="flex gap-2">
            <Button
              variant="danger"
              disabled={r.busy || !reason.trim()}
              onClick={() =>
                void submit(
                  () => api.post<A>(`/api/admin/applications/${a.id}/outcome/void`, { reason }),
                  "成果を取り消しました。パートナーに通知しました。",
                )
              }
            >
              {r.busy ? "保存中..." : "成果を取り消す"}
            </Button>
            <Button variant="secondary" onClick={() => setMode("none")} disabled={r.busy}>
              やめる
            </Button>
          </div>
        </FormBox>
      ) : null}

      {!open && mode === "none" && !paid && !isOpenOutcome(a) ? (
        <div className="flex flex-wrap gap-2">
          {confirmed && a.rewardStatus === "CONFIRMED" ? (
            <Button variant="secondary" onClick={() => begin("date")} disabled={r.busy}>
              {a.outcomeDate ? "成果発生日を訂正" : "成果発生日を入力"}
            </Button>
          ) : null}
          {confirmed && percentage && a.rewardStatus === "CONFIRMED" ? (
            <Button variant="secondary" onClick={() => begin("base")} disabled={r.busy}>
              {a.rewardBaseAmount !== null ? "算定対象の金額を訂正" : "算定対象の金額を入力"}
            </Button>
          ) : null}
          {confirmed ? (
            <Button variant="danger" onClick={() => begin("void")} disabled={r.busy}>
              成果を取り消す
            </Button>
          ) : null}
          <Button
            variant="secondary"
            disabled={r.busy}
            onClick={() => {
              if (!window.confirm("成果の確認結果を取り消しますか?報酬は未確定に戻り、確認をやり直します(パートナーには通知しません)。")) return;
              void r.run(() => api.post<A>(`/api/admin/applications/${a.id}/outcome/reset`), "確認結果を取り消しました。");
            }}
          >
            確認結果を取り消す
          </Button>
        </div>
      ) : null}
    </Section>
  );
}

// ---- 入金・支払 ----

function PaymentSection({ a, onUpdated }: { a: A; onUpdated: OnUpdated }) {
  const r = useRunner(onUpdated);
  const [holding, setHolding] = useState(false);
  const [holdReason, setHoldReason] = useState("");
  useEffect(() => {
    setHolding(false);
    r.clear();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a.id]);

  if (a.rewardStatus === "UNCONFIRMED" && !a.paymentHoldReason) return null;
  const paid = isPaid(a);
  const outcomeYmd = a.outcomeDate?.slice(0, 10) ?? null;
  const regularDue = outcomeYmd ? advertiserPaymentDueDate(closingMonthOf(outcomeYmd)) : null;

  const partnerDate = paid ? (
    "支払済み"
  ) : a.rewardAmount === null ? (
    <span className="text-warning">報酬金額の確定後</span>
  ) : a.needsReview || a.duplicateStatus === "CANDIDATE" ? (
    <span className="text-warning">未定(要確認・重複の判断後)</span>
  ) : a.paymentHoldReason ? (
    <span className="text-warning">留保中</span>
  ) : a.paymentDate ? (
    <span>
      {formatYmd(a.paymentDate)}
      {a.scheduledPaymentDate ? <span className="block text-xs font-normal text-ink-muted">運営が設定した日付</span> : null}
    </span>
  ) : (
    <span className="text-warning">未定(広告主からの入金待ち)</span>
  );

  return (
    <Section title="入金・支払" right={<RewardStatusBadge status={a.rewardStatus} />}>
      <dl className="space-y-1 text-sm">
        <Row
          label="成果報酬"
          value={a.rewardAmount === null ? <span className="text-warning">報酬金額未確定</span> : formatYen(a.rewardAmount)}
        />
        <Row
          label="広告主の入金期日"
          value={
            a.extraBillingDueDate ? (
              <span>
                {formatYmd(a.extraBillingDueDate)}
                <span className="block text-xs font-normal text-ink-muted">追加請求</span>
              </span>
            ) : regularDue ? (
              formatYmd(regularDue)
            ) : (
              "-"
            )
          }
        />
        <Row
          label="広告主からの入金"
          value={
            a.advertiserPaidAt ? (
              <span>
                確認済み
                <span className="block text-xs font-normal text-ink-muted">{formatDateTime(a.advertiserPaidAt)}</span>
              </span>
            ) : (
              <span className="text-ink-muted">未確認</span>
            )
          }
        />
        <Row label="パートナーへの支払予定日" value={partnerDate} />
        {a.paymentWaitingNotifiedAt ? (
          <Row label="入金待ちのお知らせ" value={`パートナーに通知済み(${formatDateTime(a.paymentWaitingNotifiedAt)})`} />
        ) : null}
        <Row
          label="支払の留保"
          value={a.paymentHoldReason ? <span className="text-danger">留保中(理由: {a.paymentHoldReason})</span> : "なし"}
        />
      </dl>
      <p className="text-xs text-ink-muted">支払予定日の設定・支払の記録は「パートナー支払」、広告主からの入金は「広告主入金」で行います。</p>

      <Messages notice={r.notice} error={r.error} />

      {!paid ? (
        holding ? (
          <FormBox>
            <Field label="留保する理由" hint="規約違反の疑いの調査中など。パートナーには表示されません">
              <Input maxLength={500} value={holdReason} onChange={(e) => setHoldReason(e.target.value)} />
            </Field>
            <div className="flex gap-2">
              <Button
                disabled={r.busy || !holdReason.trim()}
                onClick={async () => {
                  const ok = await r.run(
                    () => api.put<A>(`/api/admin/applications/${a.id}/hold`, { reason: holdReason }),
                    "支払を留保しました。",
                  );
                  if (ok) setHolding(false);
                }}
              >
                留保する
              </Button>
              <Button variant="secondary" onClick={() => setHolding(false)} disabled={r.busy}>
                やめる
              </Button>
            </div>
          </FormBox>
        ) : a.paymentHoldReason ? (
          <TextButton
            disabled={r.busy}
            onClick={() => void r.run(() => api.put<A>(`/api/admin/applications/${a.id}/hold`, { reason: null }), "支払の留保を解除しました。")}
          >
            留保を解除する
          </TextButton>
        ) : (
          <TextButton
            tone="muted"
            disabled={r.busy}
            onClick={() => {
              setHoldReason("");
              setHolding(true);
              r.clear();
            }}
          >
            支払を留保する
          </TextButton>
        )
      ) : null}
    </Section>
  );
}

// ---- 追加報酬・返還 ----

function AdjustmentItem({ adj, busy, onAction }: { adj: RewardAdjustmentItem; busy: boolean; onAction: (action: string, message: string) => void }) {
  const open = adj.status === "OPEN";
  return (
    <li className="space-y-1 rounded-sm border border-border p-3 text-xs">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium text-ink">
          {ADJUSTMENT_TYPE_LABEL_JA[adj.type]} {formatYen(adj.amount)}
        </span>
        <ToneBadge
          label={
            adj.status === "SETTLED" && adj.settledVia
              ? `${ADJUSTMENT_STATUS_LABEL_JA[adj.status]}(${SETTLED_VIA_LABEL[adj.settledVia] ?? adj.settledVia})`
              : ADJUSTMENT_STATUS_LABEL_JA[adj.status]
          }
          tone={adj.status === "OPEN" ? "warning" : adj.status === "SETTLED" ? "success" : "neutral"}
        />
      </div>
      <div className="text-ink">理由: {adj.reason}</div>
      <div className="text-ink-muted">
        記録 {formatDateTime(adj.createdAt)}
        {adj.createdBy ? `(${adj.createdBy})` : ""}
        {adj.settledAt ? ` ・ 精算 ${formatDateTime(adj.settledAt)}` : ""}
      </div>
      {adj.type === "ADDITIONAL" ? (
        <div className="text-ink-muted">
          広告主への請求期日 {formatYmd(adj.billingDueDate)} ・ 入金 {adj.advertiserPaidAt ? formatDateTime(adj.advertiserPaidAt) : "未確認"}
          {adj.scheduledPaymentDate ? ` ・ 支払予定日 ${formatYmd(adj.scheduledPaymentDate)}` : ""}
        </div>
      ) : (
        <div className="text-ink-muted">次回の支払と相殺: {adj.offsetPending ? "する" : "しない"}</div>
      )}
      {open ? (
        <div className="flex flex-wrap gap-3 pt-1">
          {adj.type === "CLAWBACK" ? (
            <>
              <TextButton
                disabled={busy}
                onClick={() => onAction("RETURNED", "パートナーから返還を受けたことを記録しますか?")}
              >
                返還を受けた
              </TextButton>
              <TextButton
                disabled={busy}
                onClick={() =>
                  onAction(
                    adj.offsetPending ? "OFFSET_OFF" : "OFFSET_ON",
                    adj.offsetPending ? "次回の支払と相殺しないようにしますか?" : "次回の支払から差し引いて相殺しますか?",
                  )
                }
              >
                {adj.offsetPending ? "相殺しない" : "次回の支払と相殺する"}
              </TextButton>
            </>
          ) : null}
          {!adj.payoutRequestId ? (
            <TextButton tone="danger" disabled={busy} onClick={() => onAction("CANCEL", "この記録を取り消しますか?")}>
              取り消す
            </TextButton>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}

function AdjustmentsSection({ a, onUpdated }: { a: A; onUpdated: OnUpdated }) {
  const r = useRunner(onUpdated);
  const [mode, setMode] = useState<"none" | "ADDITIONAL" | "CLAWBACK">("none");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [offset, setOffset] = useState(true);
  useEffect(() => {
    setMode("none");
    r.clear();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [a.id]);

  const canAdditional = a.rewardStatus !== "UNCONFIRMED";
  const canClawback = a.rewardStatus === "PAID";
  if (!canAdditional && a.adjustments.length === 0) return null;

  function begin(next: "ADDITIONAL" | "CLAWBACK") {
    setAmount("");
    setReason("");
    setDueDate("");
    setOffset(true);
    setMode(next);
    r.clear();
  }

  async function submit() {
    const ok = await r.run(
      () =>
        api.post<A>(`/api/admin/applications/${a.id}/adjustments`, {
          type: mode,
          amount: Number(amount),
          reason,
          billingDueDate: mode === "ADDITIONAL" && dueDate ? dueDate : undefined,
          offsetPending: mode === "CLAWBACK" ? offset : false,
        }),
      mode === "ADDITIONAL" ? "追加報酬を記録しました。パートナーに通知しました。" : "返還を記録しました。パートナーに通知しました。",
    );
    if (ok) setMode("none");
  }

  function action(adjustmentId: string, act: string, message: string) {
    if (!window.confirm(message)) return;
    void r.run(() => api.post<A>(`/api/admin/adjustments/${adjustmentId}`, { action: act }), "更新しました。");
  }

  return (
    <Section title="追加報酬・返還">
      <p className="text-xs leading-relaxed text-ink-muted">
        追加報酬: 成果の確定後に追加で確定した報酬(広告主向け利用規約 第7条第13項)。広告主に期日を決めて請求し、入金後にパートナーへ支払います。
        返還: 支払済みの報酬を規約違反等で返してもらうもの。次回の支払と相殺するか、返還を受けたら記録します。
      </p>
      {a.adjustments.length ? (
        <ul className="space-y-2">
          {a.adjustments.map((adj) => (
            <AdjustmentItem key={adj.id} adj={adj} busy={r.busy} onAction={(act, message) => action(adj.id, act, message)} />
          ))}
        </ul>
      ) : null}

      <Messages notice={r.notice} error={r.error} />

      {mode === "none" ? (
        <div className="flex flex-wrap gap-2">
          {canAdditional ? (
            <Button variant="secondary" onClick={() => begin("ADDITIONAL")} disabled={r.busy}>
              追加報酬を記録
            </Button>
          ) : null}
          {canClawback ? (
            <Button variant="secondary" onClick={() => begin("CLAWBACK")} disabled={r.busy}>
              返還を記録
            </Button>
          ) : null}
        </div>
      ) : (
        <FormBox>
          <p className="text-xs font-medium text-ink">{mode === "ADDITIONAL" ? "追加報酬を記録" : "返還を記録"}</p>
          <Field label="金額（円・税込）" hint={mode === "CLAWBACK" ? `支払済みの報酬額(${formatYen(a.rewardAmount)})以下` : undefined}>
            <Input type="number" min={1} value={amount} onChange={(e) => setAmount(e.target.value)} />
          </Field>
          <Field label="理由(必須)" hint="パートナーに通知します">
            <Input maxLength={500} value={reason} onChange={(e) => setReason(e.target.value)} />
          </Field>
          {mode === "ADDITIONAL" ? (
            <Field label="広告主への請求の期日" hint="未入力なら次の20日(金融機関の休業日は前営業日)">
              <Input type="date" value={dueDate} min={todayJst()} onChange={(e) => setDueDate(e.target.value)} />
            </Field>
          ) : (
            <label className="flex items-center gap-2 text-sm text-ink">
              <input type="checkbox" checked={offset} onChange={(e) => setOffset(e.target.checked)} />
              次回の支払から差し引いて相殺する
            </label>
          )}
          <div className="flex gap-2">
            <Button onClick={() => void submit()} disabled={r.busy || !amount || Number(amount) < 1 || !reason.trim()}>
              {r.busy ? "保存中..." : "記録する"}
            </Button>
            <Button variant="secondary" onClick={() => setMode("none")} disabled={r.busy}>
              やめる
            </Button>
          </div>
        </FormBox>
      )}
    </Section>
  );
}

// ---- 履歴 ----

function HistorySection({ applicationId, version }: { applicationId: string; version: number }) {
  const [events, setEvents] = useState<ApplicationEventItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    api
      .get<ApplicationEventItem[]>(`/api/admin/applications/${applicationId}/events`)
      .then((list) => {
        if (!cancelled) setEvents(list);
      })
      .catch(() => {
        if (!cancelled) setError("履歴の取得に失敗しました。");
      });
    return () => {
      cancelled = true;
    };
  }, [applicationId, version]);

  return (
    <Section title="履歴">
      {error ? <p className="text-xs text-danger">{error}</p> : null}
      {!error && !events ? <p className="text-xs text-ink-muted">読み込み中...</p> : null}
      {events && events.length === 0 ? <p className="text-xs text-ink-muted">まだ履歴はありません。</p> : null}
      {events && events.length > 0 ? (
        <ol className="space-y-2">
          {events.map((e) => (
            <li key={e.id} className="border-l-2 border-border pl-3 text-xs">
              <div className="text-ink-muted">
                {formatDateTime(e.createdAt)} ・ {ACTOR_LABEL[e.actor]}
                {e.actorName ? `(${e.actorName})` : ""}
              </div>
              <div className="text-ink">{e.message}</div>
            </li>
          ))}
        </ol>
      ) : null}
    </Section>
  );
}

// ---- 本体 ----

interface ApplicationDrawerProps {
  application: ApplicationListItem;
  onClose: () => void;
  onUpdated: (updated: ApplicationListItem) => void;
}

export function ApplicationDrawer({ application, onClose, onUpdated }: ApplicationDrawerProps) {
  const a = application;
  const [progressStatus, setProgressStatus] = useState<ProgressStatus>(a.progressStatus);
  const [rewardAmount, setRewardAmount] = useState<string>(a.rewardAmount === null ? "" : String(a.rewardAmount));
  const [ineligibleReason, setIneligibleReason] = useState(a.ineligibleReason ?? "");
  const [internalNotes, setInternalNotes] = useState(a.internalNotes);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // 操作のたびに増やして、履歴を読み直す
  const [version, setVersion] = useState(0);

  useEffect(() => {
    setProgressStatus(application.progressStatus);
    setRewardAmount(application.rewardAmount === null ? "" : String(application.rewardAmount));
    setIneligibleReason(application.ineligibleReason ?? "");
    setInternalNotes(application.internalNotes);
    setError(null);
  }, [application]);

  function handleUpdated(updated: ApplicationListItem) {
    onUpdated(updated);
    setVersion((v) => v + 1);
  }

  const outcomeDecided = !isOpenOutcome(a);
  const paid = isPaid(a);
  const percentage = a.case.rewardType === "PERCENTAGE";

  async function handleSave() {
    setError(null);
    setSaving(true);
    const payload: ApplicationUpdateInput = {
      progressStatus,
      // 割合報酬の報酬額は、算定対象の金額から計算する(ここでは変更しない)
      ...(percentage ? {} : { rewardAmount: rewardAmount.trim() === "" ? null : Number(rewardAmount) }),
      // 対象外にする・対象外から戻すときだけ送る(要確認の否認の理由などを、メモの保存で消さない)
      ineligibleReason:
        progressStatus === "INELIGIBLE" ? ineligibleReason.trim() || null : a.progressStatus === "INELIGIBLE" ? null : undefined,
      internalNotes,
    };
    try {
      const updated = await api.patch<ApplicationListItem>(`/api/admin/applications/${a.id}`, payload);
      handleUpdated(updated);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "保存に失敗しました。");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <button aria-label="閉じる" className="absolute inset-0 bg-ink/40" onClick={onClose} />
      <div className="relative flex h-full w-full max-w-xl flex-col overflow-y-auto bg-surface p-6 shadow-card">
        <div className="mb-4 flex items-start justify-between">
          <div>
            <h2 className="text-lg font-bold text-ink">{a.applicant.fullName}</h2>
            <p className="text-sm text-ink-muted">{a.case.title}</p>
          </div>
          <button onClick={onClose} className="rounded-sm px-2 py-1 text-sm text-ink-muted hover:bg-surface-muted hover:text-ink">
            閉じる
          </button>
        </div>

        <ReviewBanner a={a} onUpdated={handleUpdated} />
        <DuplicatePanel a={a} onUpdated={handleUpdated} />

        <dl className="mb-4 space-y-2 text-sm">
          <Row label="お問い合わせ番号" value={formatInquiryNumber(a.applicant.inquiryNumber, a.inquirySeq)} />
          <Row label="掲載企業" value={a.case.company.name} />
          <Row
            label="紹介者"
            value={
              <Link href={`/referrers/${a.referralLink.referrer.id}`} className="text-primary hover:underline">
                {a.referralLink.referrer.displayName}
              </Link>
            }
          />
          <Row
            label="紹介URL"
            value={
              a.referralLink.url ? (
                <a href={a.referralLink.url} target="_blank" rel="noopener noreferrer" className="break-all text-primary hover:underline">
                  {a.referralLink.url}
                </a>
              ) : (
                a.referralLink.code
              )
            }
          />
          <Row
            label="申込者"
            value={
              <Link href={`/applicants/${a.applicant.id}`} className="text-primary hover:underline">
                {a.applicant.fullName}
              </Link>
            }
          />
          <Row label="申込日" value={formatDate(a.createdAt)} />
          <Row label="最終更新" value={formatDateTime(a.updatedAt)} />
        </dl>

        <ProgressSection a={a} onUpdated={handleUpdated} />
        <OutcomeSection a={a} onUpdated={handleUpdated} />
        <PaymentSection a={a} onUpdated={handleUpdated} />
        <AdjustmentsSection a={a} onUpdated={handleUpdated} />

        <Section title="対応状況・メモ">
          <Field
            label="対応状況"
            hint={
              outcomeDecided
                ? "成果の確認が済んだ申込の対応状況は、確認結果を取り消すまで変更できません"
                : "「契約成立」は成果の承認を記録すると自動で設定されます。対象外にすると、自動のみなし承認・進捗確認は止まります"
            }
          >
            <Select value={progressStatus} disabled={outcomeDecided} onChange={(e) => setProgressStatus(e.target.value as ProgressStatus)}>
              {(progressStatus === "CONTRACTED" ? (["CONTRACTED", ...PROGRESS_OPTIONS] as ProgressStatus[]) : PROGRESS_OPTIONS).map((s) => (
                <option key={s} value={s} disabled={s === "CONTRACTED"}>
                  {PROGRESS_STATUS_LABEL_JA[s]}
                </option>
              ))}
            </Select>
          </Field>

          {progressStatus === "INELIGIBLE" ? (
            <Field label="対象外理由">
              <Textarea
                rows={3}
                maxLength={500}
                value={ineligibleReason}
                disabled={outcomeDecided}
                onChange={(e) => setIneligibleReason(e.target.value)}
              />
            </Field>
          ) : null}

          {percentage ? (
            <p className="text-xs text-ink-muted">割合報酬の案件です。成果報酬は算定対象の金額から自動で計算します(「成果の確認」で入力・訂正)。</p>
          ) : (
            <Field label="報酬額（円・税込）" hint={paid ? "支払済みのため変更できません" : "成果が確定すると、未入力なら案件の報酬額が入ります"}>
              <Input type="number" min={0} value={rewardAmount} disabled={paid} onChange={(e) => setRewardAmount(e.target.value)} />
            </Field>
          )}

          <Field label="社内メモ" hint="申込者・紹介者には表示されません">
            <Textarea rows={4} maxLength={2000} value={internalNotes} onChange={(e) => setInternalNotes(e.target.value)} />
          </Field>

          {error ? <p className="text-sm text-danger">{error}</p> : null}

          <div className="flex gap-2">
            <Button onClick={() => void handleSave()} disabled={saving}>
              {saving ? "保存中..." : "変更を保存"}
            </Button>
            <Button variant="secondary" onClick={onClose} type="button">
              閉じる
            </Button>
          </div>
        </Section>

        <HistorySection applicationId={a.id} version={version} />
      </div>
    </div>
  );
}
