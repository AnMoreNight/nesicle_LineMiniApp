"use client";

import Link from "next/link";
import type { PayoutRequestDto, ReferrerApplicationDto, RewardsSummaryDto } from "@nesicle/shared";
import { formatMonthJa, formatYen, formatYmdJa, PAYOUT_METHOD_LABEL_JA } from "@nesicle/shared";
import { TopBar } from "@/components/TopBar";
import { PageSpinner } from "@/components/Spinner";
import { MoneyText } from "@/components/MoneyText";
import { IconChevronRight } from "@/components/icons";
import { useApiGet } from "@/lib/useApiGet";
import { card, btnPrimary } from "@/lib/ui";
import clsx from "clsx";

function Section({ title, items }: { title: string; items: ReferrerApplicationDto[] }) {
  if (items.length === 0) return null;
  return (
    <section>
      <p className="mb-3 text-base font-extrabold text-ink-muted">{title}</p>
      <div className="space-y-2">
        {items.map((a) => (
          <div key={a.id} className={clsx(card, "flex items-center justify-between")}>
            <div>
              <p className="text-base font-bold">{a.caseTitle}</p>
              <p className="text-sm text-ink-muted">{a.applicantName} さん</p>
              {a.rewardStatus === "CONFIRMED" && a.scheduledPaymentDate ? (
                <p className="text-xs text-ink-muted">お支払い予定日: {formatYmdJa(a.scheduledPaymentDate)}</p>
              ) : a.rewardStatus === "CONFIRMED" && a.paymentWaiting ? (
                <p className="text-xs text-warning">広告主からの入金待ち(お支払い予定日は未定)</p>
              ) : null}
            </div>
            {a.rewardAmount != null ? (
              <MoneyText amount={a.rewardAmount} className="text-lg" />
            ) : (
              <span className="text-sm text-ink-muted">{a.rewardAmountPending ? "金額確定待ち" : "査定中"}</span>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}

// 報酬の受取方法(マイページで登録)。未登録だと支払えないため目立たせる。
function PayoutMethodCard({ rewards }: { rewards: RewardsSummaryDto }) {
  // 古いAPIは payoutMethod を返さない(口座の有無で代わりに判断する)
  const method = rewards.payoutMethod !== undefined ? rewards.payoutMethod : rewards.hasBankAccount ? "BANK_TRANSFER" : null;
  if (!method) {
    return (
      <div className={clsx(card, "flex items-center justify-between gap-3 border-warning/40 bg-warning-soft")}>
        <p className="text-sm font-bold text-warning">報酬の受け取りには、受取方法(銀行振込またはデジタルギフト)の登録が必要です</p>
        <Link href="/mypage/payout" className={clsx(btnPrimary, "shrink-0 !px-3 !py-2 text-sm")}>
          登録する
        </Link>
      </div>
    );
  }
  return (
    <Link href="/mypage/payout" className={clsx(card, "flex items-center justify-between")}>
      <div>
        <p className="text-sm text-ink-muted">報酬の受取方法</p>
        <p className="mt-0.5 text-base font-bold">{PAYOUT_METHOD_LABEL_JA[method]}</p>
      </div>
      <IconChevronRight className="h-5 w-5 text-ink-muted" />
    </Link>
  );
}

function ScheduleSection({ rewards }: { rewards: RewardsSummaryDto }) {
  const scheduled = rewards.scheduledPayments ?? [];
  const unscheduled = rewards.unscheduledTotal ?? 0;
  const waiting = rewards.waitingTotal ?? 0;
  const amountPending = rewards.amountPendingCount ?? 0;
  return (
    <section className={clsx(card, "space-y-3")}>
      <p className="text-base font-extrabold">お支払い予定</p>
      {scheduled.length === 0 && unscheduled === 0 && waiting === 0 && amountPending === 0 ? (
        <p className="text-sm text-ink-muted">お支払い予定の報酬はまだありません。</p>
      ) : (
        <div className="space-y-2">
          {scheduled.map((s) => (
            <div key={s.scheduledDate} className="flex items-center justify-between gap-3 border-b border-border pb-2 last:border-0 last:pb-0">
              <div>
                <p className="text-base font-bold">{formatYmdJa(s.scheduledDate)}</p>
                <p className="text-xs text-ink-muted">
                  {s.closingMonths.length ? `${s.closingMonths.map(formatMonthJa).join("・")}の成果 ・ ` : ""}
                  {s.count}件
                </p>
              </div>
              <MoneyText amount={s.amount} className="text-lg" />
            </div>
          ))}
          {waiting > 0 && (
            <p className="rounded-md bg-warning-soft px-2.5 py-1.5 text-sm text-warning">
              {formatYen(waiting)}({rewards.waitingCount ?? 0}件)は、広告主からの入金待ちのため、お支払い予定日が未定です。決まりしだいLINEでお知らせします。
            </p>
          )}
          {amountPending > 0 && (
            <p className="rounded-md bg-surface-muted px-2.5 py-1.5 text-sm text-ink-muted">
              成果が確定した{amountPending}件は、広告主からの金額の報告後に報酬額が確定します。
            </p>
          )}
          {unscheduled > 0 && (
            <p className="rounded-md bg-surface-muted px-2.5 py-1.5 text-sm text-ink-muted">
              確定済みの報酬のうち{formatYen(unscheduled)}は、お支払い予定日を確認中です。
            </p>
          )}
        </div>
      )}
      <p className="text-xs leading-relaxed text-ink-muted">
        報酬は、成果発生日の月末で締め、翌月末日(金融機関の休業日の場合は前営業日)に、ご登録の受取方法でお支払いします。お支払いは広告主からの入金確認後となります。
      </p>
    </section>
  );
}

// 規約に基づく報酬の返還のお願い(次回のお支払いから差し引く場合を含む)
function ClawbackSection({ rewards }: { rewards: RewardsSummaryDto }) {
  const list = rewards.clawbacks ?? [];
  if (list.length === 0) return null;
  return (
    <section className={clsx(card, "space-y-2 border-danger/30")}>
      <p className="text-base font-extrabold text-danger">報酬の返還のお願い</p>
      {list.map((c, i) => (
        <div key={i} className="flex items-center justify-between gap-3 text-sm">
          <span className="text-ink-muted">{c.reason}</span>
          <span className="shrink-0 font-bold tabular-nums">{formatYen(c.amount)}</span>
        </div>
      ))}
      <p className="text-xs text-ink-muted">利用規約に基づき、運営からご連絡のうえ返還または次回のお支払いとの相殺をお願いしています。</p>
    </section>
  );
}

function HistorySection({ requests }: { requests: PayoutRequestDto[] }) {
  if (requests.length === 0) return null;
  return (
    <section className={clsx(card, "space-y-2")}>
      <p className="text-base font-extrabold">お支払い履歴</p>
      {requests.map((r) => (
        <div key={r.id} className="flex items-center justify-between text-sm">
          <span className="text-ink-muted">
            {r.status === "PAID" && r.paidAt
              ? `${new Date(r.paidAt).toLocaleDateString("ja-JP")} ・ ${PAYOUT_METHOD_LABEL_JA[r.method]}`
              : `${new Date(r.requestedAt).toLocaleDateString("ja-JP")} ・ 振込申請中`}
            {r.months && r.months.length ? ` (${r.months.map(formatMonthJa).join("・")}の成果)` : ""}
          </span>
          <span className="font-bold tabular-nums">{formatYen(r.amount)}</span>
        </div>
      ))}
    </section>
  );
}

export default function RewardsPage() {
  const { data: rewards, loading: rewardsLoading } = useApiGet<RewardsSummaryDto>("/api/me/rewards");
  const { data: applications, loading: appsLoading } = useApiGet<ReferrerApplicationDto[]>("/api/me/applications");
  const { data: requests } = useApiGet<PayoutRequestDto[]>("/api/me/payout-requests");

  if (rewardsLoading || appsLoading) return <PageSpinner />;

  const confirmed = (applications ?? []).filter((a) => a.rewardStatus === "CONFIRMED");
  const paid = (applications ?? []).filter((a) => a.rewardStatus === "PAID");
  const pending = (applications ?? []).filter(
    (a) => a.rewardStatus === "UNCONFIRMED" && (a.progressStatus === "APPLIED" || a.progressStatus === "INTERVIEWING"),
  );

  return (
    <div>
      <TopBar title="報酬" />
      <main className="space-y-6 px-5 py-5">
        <section className="rounded-lg bg-ink p-5 text-white shadow-float">
          <p className="text-sm font-bold text-white/70">累計報酬(確定+支払済み)</p>
          <p className="mt-1 text-4xl font-extrabold tabular-nums">{formatYen(rewards?.lifetimeTotal ?? 0)}</p>
          <div className="mt-4 grid grid-cols-3 gap-2 text-center text-sm font-bold">
            <div className="rounded-md bg-white/10 py-2">
              <p className="text-white/60">未確定</p>
              <p className="mt-0.5">{formatYen(rewards?.unconfirmedTotal ?? 0)}</p>
            </div>
            <div className="rounded-md bg-white/10 py-2">
              <p className="text-white/60">確定・未払い</p>
              <p className="mt-0.5">{formatYen(rewards?.confirmedTotal ?? 0)}</p>
            </div>
            <div className="rounded-md bg-white/10 py-2">
              <p className="text-white/60">支払済み</p>
              <p className="mt-0.5">{formatYen(rewards?.paidTotal ?? 0)}</p>
            </div>
          </div>
        </section>

        {rewards && <PayoutMethodCard rewards={rewards} />}
        {rewards && <ScheduleSection rewards={rewards} />}
        {rewards && <ClawbackSection rewards={rewards} />}
        <HistorySection requests={requests ?? []} />

        <Section title="確定・未払い" items={confirmed} />
        <Section title="支払済み" items={paid} />
        <Section title="未確定(査定・面談中)" items={pending} />

        {confirmed.length + paid.length + pending.length === 0 && (
          <p className="text-center text-sm text-ink-muted">まだ報酬の実績がありません。</p>
        )}
      </main>
    </div>
  );
}
