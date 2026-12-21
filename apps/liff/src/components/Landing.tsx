"use client";

import { useState } from "react";
import type { ReferralLandingCaseDto } from "@nesicle/shared";
import { ExternalLink } from "./ExternalLink";
import { GuideMark } from "./GuideMark";
import { IconCheckCircle } from "./icons";
import { card } from "@/lib/ui";
import clsx from "clsx";

// 紹介URLを開いた方(申込者)の画面の部品。紹介ページ(/r/[code])と、プレビュー・画面イメージで共通。

// これより長い説明文は最初の数行だけ表示し、「続きを読む」で全文を開く。
const COLLAPSE_CHARS = 140;
const COLLAPSE_LINES = 4;

const STEPS = [
  "下のボタンからお申し込み(はじめての方のみ、お名前とご連絡先のご登録が必要です)",
  "担当企業から、ご登録の連絡先へご連絡",
  "内容にご納得いただけたら、サービスをご利用",
];

export function LandingHero({ referrerName, count }: { referrerName: string; count: number }) {
  return (
    <section className="mt-5 rounded-lg bg-primary-soft px-4 py-5 text-center">
      <p className="text-sm font-bold text-primary-ink">{referrerName} さんからのご紹介</p>
      <p className="mt-1.5 text-xl font-bold leading-snug text-ink">
        {count > 1 ? `おすすめのサービスが${count}件届いています` : "おすすめのサービスが届いています"}
      </p>
      <p className="mt-2 text-sm leading-relaxed text-ink-muted">内容をご確認のうえ、気になるサービスにお申し込みください。</p>
    </section>
  );
}

export function LandingCaseCard({
  c,
  applied = false,
  selectable = false,
  checked = false,
  onToggle,
}: {
  c: ReferralLandingCaseDto;
  applied?: boolean;
  selectable?: boolean;
  checked?: boolean;
  onToggle?: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  // Vercel(フロント)と Render(API)は同時にはデプロイされないため、古いAPIはこの項目を返さないことがある。
  const description = c.description ?? "";
  const isLong = description.length > COLLAPSE_CHARS || description.split("\n").length > COLLAPSE_LINES;

  return (
    <div className={clsx(card, "relative", selectable && "pr-12")}>
      {/* サービスが複数のときは、申し込むサービスをここで選ぶ(アプリの案件一覧と同じ位置のチェック) */}
      {selectable && (
        <label className="absolute right-4 top-4 flex cursor-pointer items-center" aria-label="このサービスに申し込む">
          <input type="checkbox" checked={checked} onChange={onToggle} className="h-6 w-6 accent-primary" />
        </label>
      )}
      <div className="flex flex-wrap gap-1.5">
        <GuideMark no={2} inline>
          <span className="rounded-md bg-primary-soft px-2 py-0.5 text-sm font-bold text-primary-ink">{c.category}</span>
        </GuideMark>
        <GuideMark no={4} inline>
          <span className="rounded-md bg-surface-muted px-2 py-0.5 text-sm font-bold text-ink-muted">{c.area}</span>
        </GuideMark>
        {applied && (
          <span className="inline-flex items-center gap-1 rounded-md bg-success-soft px-2 py-0.5 text-sm font-bold text-success">
            <IconCheckCircle className="h-4 w-4" />
            お申し込み済み
          </span>
        )}
      </div>
      <GuideMark no={26}>
        <p className="mt-2 text-lg font-bold leading-snug">{c.title}</p>
      </GuideMark>
      <GuideMark no="企業1">
        <p className="mt-0.5 text-xs text-ink-muted">提供: {c.companyName}</p>
      </GuideMark>

      {description && (
        <GuideMark no={27}>
          <div className="mt-2.5">
            <p className={clsx("whitespace-pre-line text-base leading-relaxed text-ink", isLong && !expanded && "line-clamp-4")}>
              {description}
            </p>
            {isLong && (
              <button type="button" onClick={() => setExpanded((v) => !v)} className="mt-1 text-sm font-bold text-primary">
                {expanded ? "閉じる" : "続きを読む"}
              </button>
            )}
          </div>
        </GuideMark>
      )}

      {/* 管理画面で「表示する」にした案件だけ。新しいタブで開き、この画面(申込の流れ)はそのまま残す。 */}
      {c.providerUrl && (
        <GuideMark no={[24, 25]}>
          <div className="mt-3 border-t border-border pt-2.5">
            <p className="text-xs text-ink-muted">{c.companyName}のWebサイト</p>
            <ExternalLink href={c.providerUrl} className="mt-0.5 text-sm">
              {c.providerUrl}
            </ExternalLink>
          </div>
        </GuideMark>
      )}
    </div>
  );
}

export function LandingSteps() {
  return (
    <section className="mt-6">
      <p className="mb-3 text-base font-extrabold text-ink-muted">お申し込みの流れ</p>
      <ol className="space-y-2.5">
        {STEPS.map((step, i) => (
          <li key={step} className="flex items-start gap-3 text-sm leading-relaxed text-ink">
            <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-white">
              {i + 1}
            </span>
            {step}
          </li>
        ))}
      </ol>
    </section>
  );
}

export function LandingPrivacyNote() {
  return (
    <p className="mt-6 rounded-md bg-surface-muted px-3 py-2.5 text-sm leading-relaxed text-ink-muted">
      ご入力いただく個人情報は、紹介者(OPTAS パートナー)には共有されません。内容をご確認のうえ、ご自身でお申し込みください。
    </p>
  );
}
