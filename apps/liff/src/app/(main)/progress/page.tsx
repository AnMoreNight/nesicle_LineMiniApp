"use client";

import { useEffect, useState } from "react";
import {
  formatYmdJa,
  PROGRESS_ANSWER_LABEL_JA,
  type ProgressAnswer,
  type ProgressStatus,
  type ReferrerApplicationDto,
} from "@nesicle/shared";
import { TopBar } from "@/components/TopBar";
import { EmptyState } from "@/components/EmptyState";
import { PageSpinner } from "@/components/Spinner";
import { ProgressBadge, RewardBadge } from "@/components/StatusBadge";
import { useApiGet } from "@/lib/useApiGet";
import { api, ApiError } from "@/lib/api";
import { btnOutline, btnPrimary, card, inputBase, label as labelClass } from "@/lib/ui";
import { MoneyText } from "@/components/MoneyText";
import clsx from "clsx";

type Filter = { key: string; label: string; match: (a: ReferrerApplicationDto) => boolean };

const FILTERS: Filter[] = [
  { key: "all", label: "すべて", match: () => true },
  { key: "answer", label: "回答待ち", match: (a) => a.needsPartnerAnswer === true },
  { key: "active", label: "対応中", match: (a) => (["APPLIED", "INTERVIEWING"] as ProgressStatus[]).includes(a.progressStatus) },
  { key: "contracted", label: "成立", match: (a) => a.progressStatus === "CONTRACTED" },
  { key: "ineligible", label: "対象外", match: (a) => a.progressStatus === "INELIGIBLE" },
];

// 日本時間の今日 (YYYY-MM-DD)
function todayJst() {
  return new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
const ymdJst = (iso: string) => new Date(new Date(iso).getTime() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);

// 状況によって、回答の選択肢の見せ方を変える(成果報告の取り下げ・確定後の報告は運営が確認する)
function optionLabel(a: ReferrerApplicationDto, answer: ProgressAnswer): { title: string; note?: string } {
  if (a.outcomeStatus === "AWAITING_ADVERTISER" && answer === "CANCELLED") {
    return { title: "キャンセル・成果条件未達(成果報告を取り下げる)", note: "広告主にキャンセルの確認をお願いします。" };
  }
  if ((a.outcomeStatus === "APPROVED" || a.outcomeStatus === "DEEMED_APPROVED") && answer === "CANCELLED") {
    return { title: "キャンセル・成果条件未達を報告する", note: "成果は確定済みのため、運営が内容を確認します。" };
  }
  if (a.outcomeStatus === "REJECTED" && answer === "OUTCOME_OCCURRED") {
    return { title: "成果が発生していることを報告する", note: "運営が広告主に確認します。" };
  }
  const notes: Partial<Record<ProgressAnswer, string>> = {
    OUTCOME_OCCURRED: "広告主に成果の確認をお願いします。",
    SCHEDULED: "実施予定日の翌日に、もう一度状況をおうかがいします。",
    IN_PROGRESS: "しばらくしてから、もう一度状況をおうかがいします。",
    CANCELLED: "広告主に確認をお願いします。",
    UNKNOWN: "広告主に状況を確認します。",
  };
  return { title: PROGRESS_ANSWER_LABEL_JA[answer], note: notes[answer] };
}

// 進捗の回答(任意)。成果は、広告主の承認、または期限までに回答がない場合のみなし承認で確定する。
function AnswerSheet({
  application,
  onClose,
  onAnswered,
}: {
  application: ReferrerApplicationDto;
  onClose: () => void;
  onAnswered: () => void;
}) {
  const today = todayJst();
  const options = application.allowedAnswers ?? [];
  const [answer, setAnswer] = useState<ProgressAnswer | null>(options.length === 1 ? options[0] : null);
  const [date, setDate] = useState(today);
  const [reason, setReason] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (answer === "SCHEDULED") setDate(application.partnerScheduledDate ?? today);
    if (answer === "OUTCOME_OCCURRED") setDate(today);
  }, [answer, application.partnerScheduledDate, today]);

  async function handleSubmit() {
    if (!answer) return;
    setSubmitting(true);
    setError(null);
    try {
      await api.post(`/api/me/applications/${application.id}/progress`, {
        answer,
        ...(answer === "OUTCOME_OCCURRED" || answer === "SCHEDULED" ? { date } : {}),
        ...(answer === "CANCELLED" ? { reason } : {}),
      });
      onAnswered();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "送信に失敗しました。");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-40 flex items-end justify-center bg-black/40" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label="進捗を回答する"
        className="max-h-[90vh] w-full max-w-[480px] space-y-4 overflow-y-auto rounded-t-lg bg-surface px-5 pb-8 pt-5"
        onClick={(e) => e.stopPropagation()}
      >
        <div>
          <p className="text-lg font-bold">進捗を回答する</p>
          <p className="mt-1 text-sm text-ink-muted">
            {application.applicantName} さん ・ {application.caseTitle}
          </p>
        </div>

        <div className="space-y-2" role="radiogroup" aria-label="現在の状況">
          {options.map((o) => {
            const { title, note } = optionLabel(application, o);
            return (
              <label
                key={o}
                className={clsx(
                  "flex cursor-pointer items-start gap-3 rounded-md border bg-surface px-3.5 py-3",
                  answer === o ? "border-primary ring-2 ring-primary/30" : "border-border",
                )}
              >
                <input
                  type="radio"
                  name="progress-answer"
                  value={o}
                  checked={answer === o}
                  onChange={() => setAnswer(o)}
                  className="mt-1 h-4 w-4 accent-[var(--color-primary)]"
                />
                <span>
                  <span className="block text-base font-bold">{title}</span>
                  {note && <span className="mt-0.5 block text-xs text-ink-muted">{note}</span>}
                </span>
              </label>
            );
          })}
        </div>

        {answer === "OUTCOME_OCCURRED" && (
          <div>
            <label className={labelClass} htmlFor="answer-date">
              成果が発生した日(例: 紹介した方の引っ越しが完了した日)
            </label>
            <input
              id="answer-date"
              type="date"
              className={inputBase}
              value={date}
              min={ymdJst(application.referredAt)}
              max={today}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
        )}
        {answer === "SCHEDULED" && (
          <div>
            <label className={labelClass} htmlFor="answer-date">
              実施予定日(例: 引っ越しの予定日)
            </label>
            <input id="answer-date" type="date" className={inputBase} value={date} min={today} onChange={(e) => setDate(e.target.value)} />
          </div>
        )}
        {answer === "CANCELLED" && (
          <div>
            <label className={labelClass} htmlFor="answer-reason">
              理由
            </label>
            <textarea
              id="answer-reason"
              rows={3}
              maxLength={500}
              className={inputBase}
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              placeholder="例: 引っ越しの予定がなくなったそうです"
            />
          </div>
        )}

        <p className="rounded-md bg-info-soft px-3 py-2.5 text-xs leading-relaxed text-info">
          回答は任意です(回答がなくても、報酬の受け取りや紹介に制限はありません)。成果は、掲載企業(広告主)の承認、または期限までに回答がない場合のみなし承認で確定します。回答はあとから変更できます。
        </p>
        {error && <p className="text-sm font-bold text-danger">{error}</p>}
        <div className="flex gap-2">
          <button type="button" onClick={onClose} className={clsx(btnOutline, "flex-1")} disabled={submitting}>
            キャンセル
          </button>
          <button
            type="button"
            onClick={() => void handleSubmit()}
            className={clsx(btnPrimary, "flex-1")}
            disabled={submitting || !answer || (answer === "CANCELLED" && !reason.trim())}
          >
            {submitting ? "送信中…" : "回答する"}
          </button>
        </div>
      </div>
    </div>
  );
}

// 成果の確認状況と、成果発生前の進捗の回答
function StatusNote({ a }: { a: ReferrerApplicationDto }) {
  if (a.underReview) {
    return (
      <p className="mt-3 rounded-md bg-warning-soft px-2.5 py-2 text-sm font-bold text-warning">
        運営が内容を確認しています。結果はLINEでお知らせします。
      </p>
    );
  }
  const status = a.outcomeStatus;
  if (status === "AWAITING_ADVERTISER") {
    return (
      <div className="mt-3 rounded-md bg-info-soft px-2.5 py-2 text-sm text-info">
        <p className="font-bold">
          成果報告済み{a.referrerReportedAt ? `(${new Date(a.referrerReportedAt).toLocaleDateString("ja-JP")})` : ""}・広告主の確認待ち
        </p>
        {a.approvalDeadline && (
          <p className="mt-0.5 text-xs">{formatYmdJa(a.approvalDeadline)}までに広告主の回答がない場合は、承認されたものとみなされます。</p>
        )}
      </div>
    );
  }
  if (status === "APPROVED" || status === "DEEMED_APPROVED") {
    return (
      <div className="mt-3 rounded-md bg-primary-soft px-2.5 py-2 text-sm text-primary-ink">
        <p className="font-bold">
          成果確定({status === "APPROVED" ? "広告主が承認" : "みなし承認"})
          {a.outcomeDate ? ` ・ 成果発生日 ${formatYmdJa(a.outcomeDate)}` : ""}
        </p>
        {a.rewardAmountPending ? (
          <p className="mt-0.5 text-xs">報酬額は、広告主からの金額の報告後に確定します。</p>
        ) : a.rewardStatus === "CONFIRMED" && a.scheduledPaymentDate ? (
          <p className="mt-0.5 text-xs">{formatYmdJa(a.scheduledPaymentDate)}にお支払いの予定です(広告主からの入金確認後)。</p>
        ) : a.rewardStatus === "CONFIRMED" && a.paymentWaiting ? (
          <p className="mt-0.5 text-xs">広告主からの入金待ちのため、お支払い予定日は未定です。決まりしだいお知らせします。</p>
        ) : null}
      </div>
    );
  }
  if (status === "NOT_REPORTED" && a.progressStatus !== "INELIGIBLE") {
    const mine = a.partnerProgress && a.partnerProgress !== "OUTCOME_OCCURRED" ? a.partnerProgress : null;
    if (!mine && !a.advertiserProgress) return null;
    return (
      <div className="mt-3 space-y-0.5 rounded-md bg-surface-muted px-2.5 py-2 text-sm text-ink">
        {mine && (
          <p>
            あなたの回答: <span className="font-bold">{PROGRESS_ANSWER_LABEL_JA[mine]}</span>
            {mine === "SCHEDULED" && a.partnerScheduledDate ? `(${formatYmdJa(a.partnerScheduledDate)})` : ""}
          </p>
        )}
        {a.advertiserProgress && (
          <p>
            広告主の回答: <span className="font-bold">{PROGRESS_ANSWER_LABEL_JA[a.advertiserProgress]}</span>
            {a.advertiserProgress === "SCHEDULED" && a.advertiserScheduledDate ? `(${formatYmdJa(a.advertiserScheduledDate)})` : ""}
          </p>
        )}
      </div>
    );
  }
  return null;
}

export default function ProgressPage() {
  const { data, loading, reload } = useApiGet<ReferrerApplicationDto[]>("/api/me/applications");
  const [filter, setFilter] = useState("all");
  const [answering, setAnswering] = useState<ReferrerApplicationDto | null>(null);

  // ホームの「回答をお願いします」から来たときは、回答待ちに絞って開く
  useEffect(() => {
    const f = new URLSearchParams(window.location.search).get("filter");
    if (f && FILTERS.some((x) => x.key === f)) setFilter(f);
  }, []);

  const activeFilter = FILTERS.find((f) => f.key === filter)!;
  const items = (data ?? []).filter(activeFilter.match);
  const answerCount = (data ?? []).filter((a) => a.needsPartnerAnswer).length;

  return (
    <div>
      <TopBar title="紹介状況" subtitle={`累計 ${data?.length ?? 0}件を紹介`} />
      <main className="space-y-4 px-5 py-5">
        <div className="flex gap-2 overflow-x-auto pb-1">
          {FILTERS.map((f) => (
            <button
              key={f.key}
              onClick={() => setFilter(f.key)}
              className={clsx(
                "shrink-0 rounded-full border px-3.5 py-1.5 text-sm font-bold",
                filter === f.key ? "border-primary bg-primary text-white" : "border-border bg-surface text-ink-muted",
              )}
            >
              {f.label}
              {f.key === "answer" && answerCount > 0 ? `(${answerCount})` : ""}
            </button>
          ))}
        </div>

        {loading ? (
          <PageSpinner />
        ) : items.length === 0 ? (
          <EmptyState icon="📋" title="該当する紹介実績がありません" description="紹介URLを共有すると、ここに進捗が表示されます。" />
        ) : (
          <div className="space-y-3">
            {items.map((a) => (
              <div key={a.id} className={clsx(card, a.needsPartnerAnswer && "border-warning/50")}>
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-base font-bold">{a.applicantName} さん</p>
                    <p className="text-sm text-ink-muted">{a.caseTitle}</p>
                  </div>
                  <ProgressBadge status={a.progressStatus} />
                </div>
                <div className="mt-3 flex items-center justify-between border-t border-border pt-3">
                  <RewardBadge status={a.rewardStatus} />
                  {/* 対象外になった申込には報酬がないため、金額は出さない */}
                  {a.rewardAmount != null && a.progressStatus !== "INELIGIBLE" ? (
                    <MoneyText amount={a.rewardAmount} className="text-lg" />
                  ) : a.rewardAmountPending ? (
                    <span className="text-sm font-bold text-ink-muted">金額確定待ち</span>
                  ) : null}
                </div>
                {a.ineligibleReason && (
                  <p className="mt-2 rounded-md bg-surface-muted px-2.5 py-1.5 text-sm text-ink-muted">
                    対象外理由: {a.ineligibleReason}
                  </p>
                )}
                {(a.additionalRewards ?? []).map((x, i) => (
                  <p key={i} className="mt-2 rounded-md bg-money-soft px-2.5 py-1.5 text-sm text-money">
                    追加報酬 {x.amount.toLocaleString("ja-JP")}円({x.reason}){x.paid ? " ・ 支払済み" : ""}
                  </p>
                ))}
                <p className="mt-2 text-xs text-ink-muted">紹介日: {new Date(a.referredAt).toLocaleDateString("ja-JP")}</p>

                <StatusNote a={a} />

                {(a.allowedAnswers ?? []).length > 0 && (
                  <div className="mt-3 border-t border-border pt-3">
                    {a.needsPartnerAnswer && (
                      <p className="mb-2 text-sm font-bold text-warning">紹介した方の現在の状況を教えてください。</p>
                    )}
                    <button
                      type="button"
                      onClick={() => setAnswering(a)}
                      className={clsx(
                        "w-full rounded-md py-2 text-sm font-bold transition active:scale-[.98]",
                        a.needsPartnerAnswer ? "bg-primary text-white" : "border border-primary text-primary",
                      )}
                    >
                      {a.outcomeStatus === "NOT_REPORTED" ? "進捗を回答する(任意)" : "状況を報告する"}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </main>

      {answering && (
        <AnswerSheet
          application={answering}
          onClose={() => setAnswering(null)}
          onAnswered={() => {
            setAnswering(null);
            reload();
          }}
        />
      )}
    </div>
  );
}
