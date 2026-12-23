"use client";

import { formatRateBp, type CaseDetailDto } from "@nesicle/shared";
import { ExternalLink } from "./ExternalLink";
import { GuideMark } from "./GuideMark";
import { RewardText, rewardBaseText } from "./RewardText";
import { rewardGuideNos } from "@/lib/guide";
import { card } from "@/lib/ui";

// パートナーの案件詳細の本文(案件詳細ページと、プレビュー・画面イメージで共通)
export function CaseDetailView({ c }: { c: CaseDetailDto }) {
  return (
    <main className="space-y-4 px-5 py-5">
      <div className="flex flex-wrap gap-1.5">
        <GuideMark no={2} inline>
          <span className="rounded-md bg-primary-soft px-2 py-0.5 text-sm font-bold text-primary-ink">{c.category}</span>
        </GuideMark>
        <GuideMark no={4} inline>
          <span className="rounded-md bg-surface-muted px-2 py-0.5 text-sm font-bold text-ink-muted">{c.area}</span>
        </GuideMark>
      </div>
      <GuideMark no={3}>
        <h1 className="text-2xl font-extrabold leading-snug">{c.title}</h1>
      </GuideMark>
      <div className="space-y-0.5 text-sm text-ink-muted">
        <GuideMark no="企業1">
          <p>掲載企業: {c.companyName}</p>
        </GuideMark>
        {/* 管理画面で「表示する」にした案件だけ。紹介先の画面に出るURLと同じ。 */}
        {c.providerUrl && (
          <GuideMark no={[24, 25]}>
            <p className="flex items-start gap-1">
              <span className="shrink-0">Webサイト:</span>
              <ExternalLink href={c.providerUrl}>{c.providerUrl}</ExternalLink>
            </p>
          </GuideMark>
        )}
      </div>

      <GuideMark no={rewardGuideNos(c)}>
        <div className={card}>
          <p className="text-sm text-ink-muted">紹介報酬</p>
          <RewardText item={c} className="text-3xl" />
          {c.rewardType === "PERCENTAGE" && c.rewardRateBp ? (
            <p className="mt-1 text-sm leading-relaxed text-ink-muted">
              広告主が報告する{rewardBaseText(c)}の金額に{formatRateBp(c.rewardRateBp)}%を掛けた額です(1円未満切り上げ、税込)。
            </p>
          ) : null}
        </div>
      </GuideMark>

      <GuideMark no={6}>
        <section className="space-y-2">
          <h2 className="text-base font-extrabold">サービス内容</h2>
          <p className="whitespace-pre-line text-base leading-relaxed text-ink">{c.description}</p>
        </section>
      </GuideMark>

      {c.eligibilityNotes && (
        <GuideMark no={13}>
          <section className="space-y-1 rounded-md bg-info-soft p-3">
            <h2 className="text-sm font-extrabold text-info">対象条件</h2>
            <p className="text-sm leading-relaxed text-ink">{c.eligibilityNotes}</p>
          </section>
        </GuideMark>
      )}
      {c.ineligibleNotes && (
        <GuideMark no={14}>
          <section className="space-y-1 rounded-md bg-warning-soft p-3">
            <h2 className="text-sm font-extrabold text-warning">対象外となる場合</h2>
            <p className="text-sm leading-relaxed text-ink">{c.ineligibleNotes}</p>
          </section>
        </GuideMark>
      )}
      {c.rewardTimingNotes && (
        <GuideMark no={15}>
          <section className="space-y-1 rounded-md bg-money-soft p-3">
            <h2 className="text-sm font-extrabold text-money">報酬が確定するタイミング</h2>
            <p className="text-sm leading-relaxed text-ink">{c.rewardTimingNotes}</p>
          </section>
        </GuideMark>
      )}
    </main>
  );
}
