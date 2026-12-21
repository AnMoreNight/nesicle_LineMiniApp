"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import type { CasePreviewDto } from "@nesicle/shared";
import { CaseScreens, GuideToggle } from "@/components/CaseScreens";
import { ShowGuideNumbers } from "@/components/GuideMark";
import { EmptyState } from "@/components/EmptyState";
import { OperatorInfo } from "@/components/OperatorInfo";
import { PageSpinner } from "@/components/Spinner";
import { useApiGet } from "@/lib/useApiGet";

// 案件のプレビュー(ログインなし)。管理画面で発行したURLを広告主に送り、公開前に掲載内容を確認していただく。
// パートナー・申込者に表示される画面を、保存済みの内容で実際と同じ部品を使って表示する。紹介・申込はできない。

const dateJa = (iso: string) =>
  new Date(iso).toLocaleDateString("ja-JP", { timeZone: "Asia/Tokyo", year: "numeric", month: "long", day: "numeric" });

function statusText(d: CasePreviewDto): string {
  if (d.status === "DRAFT") return "下書き（まだ公開されていません）";
  if (d.status === "SUSPENDED") return "停止中（パートナーには表示されていません）";
  return d.listingEnded ? "掲載終了（掲載終了日を過ぎています）" : "公開中";
}

export default function CasePreviewPage() {
  const { token } = useParams<{ token: string }>();
  const { data, loading, error } = useApiGet<CasePreviewDto>(`/api/preview/cases/${token}`);
  const [numbers, setNumbers] = useState(false);

  if (loading) return <PageSpinner />;
  if (error || !data) {
    return (
      <div className="px-6 py-16">
        <EmptyState
          icon="🔗"
          title="プレビューを表示できません"
          description={error ?? "URLをご確認ください。期限が切れている場合は、OPTASにお問い合わせください。"}
        />
      </div>
    );
  }

  return (
    <div className="px-5 pb-12 pt-6">
      <p className="text-center text-xl font-extrabold">OPTAS</p>

      <section className="mt-4 rounded-lg border border-border bg-surface px-4 py-4">
        <p className="text-lg font-extrabold">掲載内容のプレビュー</p>
        <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">
          公開前の確認用のページです。パートナー（紹介する方）と申込者（紹介URLから申し込む方）に表示される画面を、登録済みの内容で表示しています。このページから紹介・申込はできません。
        </p>
        <dl className="mt-3 space-y-1 border-t border-border pt-3 text-sm">
          <div className="flex gap-2">
            <dt className="w-24 shrink-0 text-ink-muted">掲載企業</dt>
            <dd className="font-bold">{data.detail.companyName}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="w-24 shrink-0 text-ink-muted">掲載の状態</dt>
            <dd className="font-bold">{statusText(data)}</dd>
          </div>
          <div className="flex gap-2">
            <dt className="w-24 shrink-0 text-ink-muted">URLの有効期限</dt>
            <dd>{dateJa(data.expiresAt)}まで</dd>
          </div>
        </dl>
        <p className="mt-3 text-xs leading-relaxed text-ink-muted">
          修正のご依頼は、OPTASの担当者にお知らせください。修正後にこのページを開き直すと、最新の内容が表示されます。
        </p>
      </section>

      <div className="mt-4">
        <GuideToggle on={numbers} onChange={setNumbers} />
      </div>

      <div className="mt-6">
        <ShowGuideNumbers on={numbers}>
          <CaseScreens data={data} />
        </ShowGuideNumbers>
      </div>

      <OperatorInfo className="mt-10" />
    </div>
  );
}
