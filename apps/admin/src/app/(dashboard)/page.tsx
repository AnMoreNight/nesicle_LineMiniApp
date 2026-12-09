"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api, ApiError } from "@/lib/api";
import { formatYen } from "@/lib/format";
import { KpiCard } from "@/components/KpiCard";
import { ErrorState, LoadingState, PageHeader } from "@/components/ui";
import type { AdminStats } from "@/types/admin";

export default function DashboardPage() {
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api
      .get<AdminStats>("/api/admin/stats")
      .then(setStats)
      .catch((err) => setError(err instanceof ApiError ? err.message : "統計情報の取得に失敗しました。"));
  }, []);

  return (
    <div>
      <PageHeader title="ダッシュボード" />
      {error ? <ErrorState message={error} /> : null}
      {!error && !stats ? <LoadingState /> : null}
      {stats ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <KpiCard label="紹介者数" value={`${stats.referrerCount.toLocaleString("ja-JP")}人`} />
          <KpiCard label="公開中の案件数" value={`${stats.publishedCaseCount.toLocaleString("ja-JP")}件`} />
          <KpiCard label="今月の申込件数" value={`${stats.applicationsThisMonth.toLocaleString("ja-JP")}件`} />
          <KpiCard label="支払待ち報酬合計" value={formatYen(stats.pendingPayoutTotal)} hint="成果確定・未払いの報酬合計" />
          <KpiCard label="今月の支払済み報酬合計" value={formatYen(stats.paidThisMonthTotal)} />
          {stats.awaitingAdvertiserCount !== undefined ? (
            <Link href="/outcomes?view=awaiting" className="block">
              <KpiCard
                label="広告主の確認待ち"
                value={`${stats.awaitingAdvertiserCount.toLocaleString("ja-JP")}件`}
                hint="パートナーから成果報告があり、広告主の承認を待っている申込"
              />
            </Link>
          ) : null}
        </div>
      ) : null}
      {stats && stats.needsReviewCount !== undefined ? (
        <>
          <h2 className="mb-3 mt-8 text-sm font-bold text-ink">対応が必要な申込</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {(
              [
                ["needsReview", "要確認", stats.needsReviewCount, "広告主とパートナーの報告が食い違うなど、運営の判断が必要"],
                ["duplicates", "重複候補", stats.duplicateCandidateCount, "同じ案件で電話番号またはメールアドレスが同じ申込"],
                ["longPending", "長期未確定", stats.longPendingCount, "再通知の上限を超えても回答がなく、自動通知を止めた申込"],
                ["amountPending", "報酬金額未確定", stats.amountPendingCount, "割合報酬で、算定対象の金額が未入力のまま確定した成果"],
              ] as const
            ).map(([view, label, count, hint]) => (
              <Link key={view} href={`/outcomes?view=${view}`} className="block">
                <KpiCard label={label} value={`${(count ?? 0).toLocaleString("ja-JP")}件`} hint={hint} />
              </Link>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}
