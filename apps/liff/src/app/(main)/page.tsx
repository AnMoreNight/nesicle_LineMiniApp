"use client";

import Link from "next/link";
import { formatYen, type CaseSummaryDto, type ReferrerApplicationDto, type RewardsSummaryDto } from "@nesicle/shared";
import { TopBar } from "@/components/TopBar";
import { CaseCard } from "@/components/CaseCard";
import { PageSpinner } from "@/components/Spinner";
import { useApiGet } from "@/lib/useApiGet";
import { useCartStore } from "@/lib/cartStore";
import { useSession } from "@/lib/session";

export default function HomePage() {
  const { user } = useSession();
  const { data: rewards, loading: rewardsLoading } = useApiGet<RewardsSummaryDto>("/api/me/rewards");
  const { data: cases, loading: casesLoading } = useApiGet<CaseSummaryDto[]>("/api/cases");
  // 進捗確認への回答をお願いしている紹介(アプリを開いたときに表示する。回答は任意)
  const { data: applications } = useApiGet<ReferrerApplicationDto[]>("/api/me/applications");
  const answerCount = (applications ?? []).filter((a) => a.needsPartnerAnswer).length;
  const items = useCartStore((s) => s.items);
  const toggle = useCartStore((s) => s.toggle);

  if (rewardsLoading || casesLoading) return <PageSpinner />;

  const recommended = (cases ?? []).slice(0, 2);

  return (
    <div>
      <TopBar title="OPTAS パートナー" subtitle={user ? `${user.displayName} さん、こんにちは` : undefined} />
      <main className="space-y-6 px-5 py-5">
        {answerCount > 0 && (
          <Link
            href="/progress?filter=answer"
            className="flex items-center justify-between gap-3 rounded-lg border border-warning/40 bg-warning-soft px-4 py-3"
          >
            <span>
              <span className="block text-base font-bold text-warning">紹介した方の進捗を教えてください({answerCount}件)</span>
              <span className="mt-0.5 block text-xs text-warning">回答は任意です。掲載企業への確認に役立ちます。</span>
            </span>
            <span className="shrink-0 text-sm font-bold text-warning">回答する →</span>
          </Link>
        )}

        <section className="rounded-lg bg-gradient-to-br from-primary to-[#048848] p-5 text-white shadow-float">
          <p className="text-sm font-bold opacity-80">これまでの確定報酬</p>
          <p className="mt-1 text-4xl font-extrabold tabular-nums">{formatYen((rewards?.confirmedTotal ?? 0) + (rewards?.paidTotal ?? 0))}</p>
          <div className="mt-3 flex flex-wrap gap-2 text-sm font-bold">
            <span className="rounded-md bg-white/20 px-2.5 py-1.5">未確定 {formatYen(rewards?.unconfirmedTotal ?? 0)}</span>
            <span className="rounded-md bg-white/20 px-2.5 py-1.5">支払済み {formatYen(rewards?.paidTotal ?? 0)}</span>
          </div>
          {rewards && !(rewards.payoutMethod !== undefined ? rewards.payoutMethod : rewards.hasBankAccount) && (
            <Link href="/mypage/payout" className="mt-3 block text-sm font-bold underline underline-offset-2 opacity-90">
              報酬の受取方法を登録する →
            </Link>
          )}
        </section>

        <section>
          <div className="mb-3 flex items-end justify-between">
            <p className="text-lg font-extrabold">おすすめ案件</p>
            <Link href="/cases" className="text-sm font-bold text-primary">
              すべて見る
            </Link>
          </div>
          <div className="space-y-3">
            {recommended.map((c) => (
              <CaseCard
                key={c.id}
                item={c}
                showAddButton
                inCart={items.some((i) => i.id === c.id)}
                onToggleCart={toggle}
              />
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
