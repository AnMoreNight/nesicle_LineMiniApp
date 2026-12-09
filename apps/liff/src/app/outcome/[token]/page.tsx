"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import clsx from "clsx";
import {
  BASE_TAX_MODE_LABEL_JA,
  formatRateBp,
  formatYmdJa,
  percentageReward,
  PROGRESS_ANSWER_LABEL_JA,
  type AdvertiserOutcomeDto,
  type ProgressAnswer,
} from "@nesicle/shared";
import { api, ApiError } from "@/lib/api";
import { btnPrimary, card, inputBase, label as labelClass } from "@/lib/ui";
import { OperatorInfo } from "@/components/OperatorInfo";
import { PageSpinner } from "@/components/Spinner";

// 広告主(掲載企業)向けの成果確認ページ(ログインなし。メールのリンクから開く)。
// 広告主向け利用規約 第7条第2項(成果の報告・承認、または承認しない旨の通知)・第3項(割合報酬の金額の申告)。

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between gap-3 border-b border-border py-2 text-sm last:border-0">
      <span className="shrink-0 text-ink-muted">{label}</span>
      <span className="text-right font-bold">{value}</span>
    </div>
  );
}

function baseText(d: AdvertiserOutcomeDto): string {
  const label = d.rewardBaseLabel?.trim() || "算定対象の金額";
  return d.rewardBaseTaxMode ? `${label}(${BASE_TAX_MODE_LABEL_JA[d.rewardBaseTaxMode]})` : label;
}

function Result({ data }: { data: AdvertiserOutcomeDto }) {
  if (data.outcomeStatus === "APPROVED" || data.outcomeStatus === "DEEMED_APPROVED") {
    return (
      <div className="rounded-md bg-success-soft px-3 py-3 text-sm leading-relaxed text-success">
        <p className="font-bold">
          {data.outcomeStatus === "APPROVED"
            ? "成果を承認いただきました。ありがとうございます。"
            : "ご回答の期限までにご回答がなかったため、成果を承認したものとみなしました(広告主向け利用規約 第7条第2項)。"}
        </p>
        {data.outcomeDate && <p className="mt-1">成果発生日: {formatYmdJa(data.outcomeDate)}</p>}
        {data.rewardType === "PERCENTAGE" && data.rewardBaseAmount != null && data.rewardAmount != null && (
          <p className="mt-1">
            算定対象の金額: {data.rewardBaseAmount.toLocaleString("ja-JP")}円 → 成果報酬 {data.rewardAmount.toLocaleString("ja-JP")}円(税込)
          </p>
        )}
      </div>
    );
  }
  if (data.outcomeStatus === "REJECTED") {
    return (
      <div className="rounded-md bg-surface-muted px-3 py-3 text-sm leading-relaxed text-ink">
        <p className="font-bold">「承認しない(キャンセル・成果条件未達)」とご回答いただきました。</p>
        {data.rejectReason && <p className="mt-1 whitespace-pre-wrap">理由: {data.rejectReason}</p>}
        <p className="mt-1 text-ink-muted">理由の詳細や資料について、OPTASからお問い合わせすることがあります。</p>
      </div>
    );
  }
  return (
    <div className="rounded-md bg-surface-muted px-3 py-3 text-sm leading-relaxed text-ink">
      このお申し込みは、現在ご回答いただけない状態です。OPTASまでお問い合わせください。
    </div>
  );
}

// 割合報酬の算定対象の金額の入力欄(入力すると成果報酬の見込みを表示する)
function BaseAmountField({ data, value, onChange }: { data: AdvertiserOutcomeDto; value: string; onChange: (v: string) => void }) {
  const amount = Number(value);
  const rate = data.rewardRateBp ?? 0;
  const preview = value.trim() !== "" && Number.isInteger(amount) && amount >= 0 && rate > 0 ? percentageReward(amount, rate) : null;
  return (
    <div>
      <label className={labelClass} htmlFor="base-amount">
        算定対象の金額: {baseText(data)}
      </label>
      <input
        id="base-amount"
        inputMode="numeric"
        className={inputBase}
        value={value}
        onChange={(e) => onChange(e.target.value.replace(/[^\d]/g, ""))}
        placeholder="例: 300000"
      />
      <p className="mt-1 text-xs text-ink-muted">
        成果報酬は、この金額の{formatRateBp(rate)}%(1円未満切り捨て、税込)です。
        {preview !== null && <span className="font-bold text-ink"> 成果報酬: {preview.toLocaleString("ja-JP")}円</span>}
      </p>
    </div>
  );
}

export default function AdvertiserOutcomePage() {
  const params = useParams<{ token: string }>();
  const token = params.token;
  const [data, setData] = useState<AdvertiserOutcomeDto | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<ProgressAnswer | null>(null);
  const [date, setDate] = useState("");
  const [reason, setReason] = useState("");
  const [baseAmount, setBaseAmount] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  function load() {
    api
      .get<AdvertiserOutcomeDto>(`/api/advertiser/outcomes/${encodeURIComponent(token)}`)
      .then(setData)
      .catch((err) => setLoadError(err instanceof ApiError ? err.message : "読み込みに失敗しました。"));
  }
  useEffect(load, [token]);

  useEffect(() => {
    if (!data) return;
    if (answer === "OUTCOME_OCCURRED") setDate(data.referrerOutcomeDate ?? data.maxOutcomeDate);
    if (answer === "SCHEDULED") setDate(data.advertiserScheduledDate ?? data.maxOutcomeDate);
  }, [answer, data]);

  const awaiting = data?.outcomeStatus === "AWAITING_ADVERTISER";
  const options = data?.allowedAnswers ?? [];
  const percentage = data?.rewardType === "PERCENTAGE";

  const optionTitle = useMemo(
    () => (o: ProgressAnswer) => {
      if (awaiting && o === "OUTCOME_OCCURRED") return "成果を承認する";
      if (awaiting && o === "CANCELLED") return "承認しない(キャンセル・成果条件未達)";
      return PROGRESS_ANSWER_LABEL_JA[o];
    },
    [awaiting],
  );

  async function submit() {
    if (!answer || !data) return;
    setSubmitting(true);
    setError(null);
    try {
      const body = {
        answer,
        ...(answer === "OUTCOME_OCCURRED" || answer === "SCHEDULED" ? { date } : {}),
        ...(answer === "CANCELLED" ? { reason } : {}),
        ...(answer === "OUTCOME_OCCURRED" && percentage ? { baseAmount: Number(baseAmount) } : {}),
      };
      const updated = await api.post<AdvertiserOutcomeDto>(`/api/advertiser/outcomes/${encodeURIComponent(token)}/progress`, body);
      setData(updated);
      setDone(answer === "SCHEDULED" || answer === "IN_PROGRESS" ? "ご回答ありがとうございます。状況が変わりましたら、こちらのページから変更できます。" : null);
      setAnswer(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "送信に失敗しました。時間をおいて再度お試しください。");
      if (err instanceof ApiError && err.status === 409) load();
    } finally {
      setSubmitting(false);
    }
  }

  async function submitAmount() {
    setSubmitting(true);
    setError(null);
    try {
      const updated = await api.post<AdvertiserOutcomeDto>(`/api/advertiser/outcomes/${encodeURIComponent(token)}/amount`, {
        baseAmount: Number(baseAmount),
      });
      setData(updated);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "送信に失敗しました。");
    } finally {
      setSubmitting(false);
    }
  }

  if (loadError) {
    return (
      <main className="space-y-4 px-5 py-8">
        <p className="text-lg font-bold">成果のご確認</p>
        <p className="rounded-md bg-surface-muted px-3 py-3 text-sm text-ink">{loadError}</p>
        <OperatorInfo className="pt-4" />
      </main>
    );
  }
  if (!data) return <PageSpinner />;

  const partnerReported = awaiting || data.referrerReportedAt !== null;
  const canAnswer = options.length > 0 && !data.underReview;
  const submitDisabled =
    submitting ||
    !answer ||
    ((answer === "OUTCOME_OCCURRED" || answer === "SCHEDULED") && !date) ||
    (answer === "CANCELLED" && !reason.trim()) ||
    (answer === "OUTCOME_OCCURRED" && percentage && baseAmount.trim() === "");

  return (
    <main className="space-y-4 px-5 py-6">
      <div>
        <p className="text-xs font-bold text-ink-muted">OPTAS 広告主様向け</p>
        <p className="mt-0.5 text-xl font-extrabold">成果のご確認</p>
      </div>

      <section className={card}>
        <Row label="お問い合わせ番号" value={data.inquiryNumber} />
        <Row label="案件" value={data.caseTitle} />
        <Row label="掲載企業" value={data.companyName} />
        <Row label="お申し込みの方" value={`${data.applicantName} 様`} />
        <Row label="お申し込み日" value={formatYmdJa(data.appliedOn)} />
        {partnerReported && data.referrerOutcomeDate && <Row label="パートナーが報告した成果発生日" value={formatYmdJa(data.referrerOutcomeDate)} />}
        {awaiting && data.approvalDeadline && <Row label="ご回答の期限" value={formatYmdJa(data.approvalDeadline)} />}
        {percentage && data.rewardRateBp ? <Row label="成果報酬" value={`${baseText(data)}の${formatRateBp(data.rewardRateBp)}%`} /> : null}
      </section>

      {done && <p className="rounded-md bg-success-soft px-3 py-2.5 text-sm text-success">{done}</p>}

      {data.underReview ? (
        <p className="rounded-md bg-warning-soft px-3 py-3 text-sm leading-relaxed text-warning">
          このお申し込みは、OPTASで内容を確認しています。確認のため、OPTASからご連絡することがあります。
        </p>
      ) : data.amountPending ? (
        <section className={clsx(card, "space-y-3")}>
          <p className="text-sm leading-relaxed text-ink">
            成果は確定しています。成果報酬の計算のため、算定対象の金額をご入力ください(広告主向け利用規約 第7条第3項)。
          </p>
          <BaseAmountField data={data} value={baseAmount} onChange={setBaseAmount} />
          {error && <p className="text-sm font-bold text-danger">{error}</p>}
          <button
            type="button"
            className={clsx(btnPrimary, "w-full")}
            disabled={submitting || baseAmount.trim() === ""}
            onClick={() => void submitAmount()}
          >
            {submitting ? "送信中…" : "金額を報告する"}
          </button>
        </section>
      ) : !canAnswer ? (
        <Result data={data} />
      ) : (
        <>
          {data.partnerCancelled && (
            <p className="rounded-md bg-warning-soft px-3 py-2.5 text-sm leading-relaxed text-warning">
              パートナー(紹介者)から「キャンセル・成果条件未達」の報告がありました{data.partnerReason ? `(理由: ${data.partnerReason})` : ""}。状況をご確認のうえ、ご回答ください。
            </p>
          )}
          <p className="text-sm leading-relaxed text-ink">
            {awaiting
              ? "このお申し込みについて、OPTASのパートナー(紹介者)から成果の報告がありました。成果条件を満たしているかご確認のうえ、ご回答ください。"
              : "このお申し込みの現在の状況をお知らせください。成果条件を達成した場合は、「成果発生済み」として成果発生日をご報告ください(成果の報告・承認となります)。"}
          </p>
          {!awaiting && data.advertiserProgress && data.advertiserProgress !== "OUTCOME_OCCURRED" && (
            <p className="rounded-md bg-surface-muted px-3 py-2 text-sm text-ink">
              現在のご回答: <span className="font-bold">{PROGRESS_ANSWER_LABEL_JA[data.advertiserProgress]}</span>
              {data.advertiserProgress === "SCHEDULED" && data.advertiserScheduledDate ? `(${formatYmdJa(data.advertiserScheduledDate)})` : ""}
              ・変更できます
            </p>
          )}
          <p className="rounded-md bg-info-soft px-3 py-2.5 text-xs leading-relaxed text-info">
            広告主向け利用規約 第7条第2項に基づき、成果発生日から{data.approvalDays}日以内に、成果の報告および承認(または承認しない旨の通知)をお願いしております。
            {awaiting && data.approvalDeadline ? "ご回答の期限までにご回答がない場合は、成果を承認したものとみなされます。" : ""}
          </p>

          <section className={clsx(card, "space-y-3")}>
            <div className="space-y-2" role="radiogroup" aria-label="回答">
              {options.map((o) => (
                <label
                  key={o}
                  className={clsx(
                    "flex cursor-pointer items-center gap-3 rounded-md border bg-surface px-3.5 py-3",
                    answer === o ? "border-primary ring-2 ring-primary/30" : "border-border",
                  )}
                >
                  <input
                    type="radio"
                    name="answer"
                    value={o}
                    checked={answer === o}
                    onChange={() => setAnswer(o)}
                    className="h-4 w-4 accent-[var(--color-primary)]"
                  />
                  <span className="text-base font-bold">{optionTitle(o)}</span>
                </label>
              ))}
            </div>

            {answer === "OUTCOME_OCCURRED" && (
              <>
                <div>
                  <label className={labelClass} htmlFor="outcome-date">
                    成果発生日(成果条件を達成した日)
                  </label>
                  <input
                    id="outcome-date"
                    type="date"
                    className={inputBase}
                    value={date}
                    min={data.minOutcomeDate}
                    max={data.maxOutcomeDate}
                    onChange={(e) => setDate(e.target.value)}
                  />
                  <p className="mt-1 text-xs text-ink-muted">成果報酬は、成果発生日の月末で締めてご請求します。</p>
                </div>
                {percentage && <BaseAmountField data={data} value={baseAmount} onChange={setBaseAmount} />}
              </>
            )}
            {answer === "SCHEDULED" && (
              <div>
                <label className={labelClass} htmlFor="scheduled-date">
                  実施予定日
                </label>
                <input
                  id="scheduled-date"
                  type="date"
                  className={inputBase}
                  value={date}
                  min={data.maxOutcomeDate}
                  onChange={(e) => setDate(e.target.value)}
                />
                <p className="mt-1 text-xs text-ink-muted">実施予定日の翌日に、あらためて状況をおうかがいします。</p>
              </div>
            )}
            {answer === "CANCELLED" && (
              <div>
                <label className={labelClass} htmlFor="reason">
                  理由(所定の承認拒否事由に基づいてご記入ください)
                </label>
                <textarea
                  id="reason"
                  rows={4}
                  maxLength={500}
                  className={inputBase}
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="例: お申し込み後にキャンセルされたため"
                />
                <p className="mt-1 text-xs text-ink-muted">
                  理由はパートナーにもお知らせします。理由の詳細や資料について、OPTASからお問い合わせすることがあります。
                </p>
              </div>
            )}
            {error && <p className="text-sm font-bold text-danger">{error}</p>}
            <button
              type="button"
              className={clsx(btnPrimary, "w-full", answer === "CANCELLED" && "!bg-danger")}
              disabled={submitDisabled}
              onClick={() => void submit()}
            >
              {submitting ? "送信中…" : "回答する"}
            </button>
          </section>
        </>
      )}

      <OperatorInfo className="pt-4" />
    </main>
  );
}
