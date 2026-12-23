"use client";

import type { ReactNode } from "react";
import type { CaseDetailDto, ReferralLandingCaseDto, ReferralLinkCaseDto, ReferralLinkDto } from "@nesicle/shared";
import { buildShareMessage } from "@/lib/share";
import { btnPrimary } from "@/lib/ui";
import { CaseCard } from "./CaseCard";
import { CaseDetailView } from "./CaseDetailView";
import { TransactionTermsContent } from "./TransactionTermsSheet";
import { LandingCaseCard, LandingHero, LandingPrivacyNote, LandingSteps } from "./Landing";
import { GuideBadge, GuideMark } from "./GuideMark";
import clsx from "clsx";

// 案件1件分の、パートナー・申込者に表示される画面(プレビューと画面イメージで共通)。
// 実際の画面と同じ部品で表示し、紹介・申込のボタンは押せない見た目にする。

export interface CaseScreensData {
  detail: CaseDetailDto;
  linkCase: ReferralLinkCaseDto;
  landing: ReferralLandingCaseDto;
  digitalGiftEnabled: boolean;
}

// 紹介URLを発行したパートナーごとに変わる部分の表示
const PARTNER_PLACEHOLDER = "（パートナー名）";
const SAMPLE_REFERRAL_URL = "https://app.optas.co.jp/r/（紹介URLごとの文字列）";

function Screen({ id, label, title, note, children }: { id: string; label: string; title: string; note: ReactNode; children: ReactNode }) {
  return (
    <section id={id} className="scroll-mt-4">
      <p className="break-after-avoid text-base font-extrabold">
        <span className="mr-1.5 inline-flex h-6 min-w-6 items-center justify-center rounded-md bg-ink px-1.5 text-sm text-white">{label}</span>
        {title}
      </p>
      <div className="mt-1 break-after-avoid text-xs leading-relaxed text-ink-muted">{note}</div>
      <div className="mt-2.5 overflow-hidden rounded-lg border-2 border-stone-300 bg-bg">{children}</div>
    </section>
  );
}

function ScreenHeader({ title }: { title: string }) {
  return <p className="border-b border-border bg-surface px-5 py-3.5 text-lg font-bold">{title}</p>;
}

// 押せないボタン(プレビューでは紹介・申込をしない)
function InertButton({ children }: { children: ReactNode }) {
  return (
    <div className="border-t border-border bg-surface p-3">
      <div aria-disabled="true" className={clsx(btnPrimary, "w-full cursor-default")}>
        {children}
      </div>
    </div>
  );
}

/** 記入シートの番号の表示を切り替えるスイッチ */
export function GuideToggle({ on, onChange }: { on: boolean; onChange: (on: boolean) => void }) {
  return (
    <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-border bg-surface px-4 py-3">
      <input type="checkbox" checked={on} onChange={(e) => onChange(e.target.checked)} className="mt-0.5 h-5 w-5 accent-primary" />
      <span className="text-sm">
        <span className="font-bold text-ink">記入シートの番号を表示</span>
        <span className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs leading-relaxed text-ink-muted">
          <GuideBadge no={3} />
          はシート「案件」、
          <GuideBadge no="企業1" />
          はシート「掲載企業」、
          <GuideBadge no="個別1" />
          はシート「個別取引条件」の番号です。
        </span>
      </span>
    </label>
  );
}

export function CaseScreens({ data }: { data: CaseScreensData }) {
  const { detail, linkCase, landing } = data;
  // 取引条件の①(受託者)・②(業務委託をした日)は、紹介URLを発行したときの内容になる
  const link: ReferralLinkDto = {
    id: "preview",
    code: "",
    url: SAMPLE_REFERRAL_URL,
    createdAt: new Date().toISOString(),
    cases: [linkCase],
    referrerName: PARTNER_PLACEHOLDER,
    digitalGiftEnabled: data.digitalGiftEnabled,
  };
  const shareLines = buildShareMessage(SAMPLE_REFERRAL_URL, [landing.title]).split("\n");

  return (
    <div className="space-y-8">
      <Screen id="screen-card" label="A" title="パートナー：案件カード" note="ホーム・案件・紹介の各画面に並ぶカードです。">
        <div className="p-4">
          <CaseCard item={detail} detailHref="#screen-detail" />
        </div>
      </Screen>

      <Screen id="screen-detail" label="B" title="パートナー：案件詳細" note="案件カードの「詳細」から開く画面です。">
        <ScreenHeader title="案件詳細" />
        <CaseDetailView c={detail} />
        <InertButton>この案件を紹介する →</InertButton>
      </Screen>

      <Screen
        id="screen-terms"
        label="C"
        title="パートナー：取引条件（紹介URLの「詳細」）"
        note={
          <>
            パートナーが発行した紹介URLの「詳細」から開く画面です。<span className="font-bold text-ink">①〜⑧の丸数字は、この画面の見出しの番号です</span>
            （フリーランス法で明示が必要な事項）。①の受託者名と②の日付は、紹介URLを発行したパートナーごとに変わります。
          </>
        }
      >
        <ScreenHeader title="取引条件" />
        <div className="bg-surface px-5 pb-6 pt-3">
          <TransactionTermsContent link={link} />
        </div>
      </Screen>

      <Screen
        id="screen-landing"
        label="D"
        title="申込者：申込ページ（紹介URLを開いた画面）"
        note="パートナーから紹介URLを受け取った方が開く画面です。紹介報酬や、紹介者向けの案件タイトル・説明は表示されません。"
      >
        <div className="px-5 pb-6 pt-6">
          <p className="text-center text-xl font-extrabold">OPTAS</p>
          <LandingHero referrerName={PARTNER_PLACEHOLDER} count={1} />
          <p className="mb-3 mt-6 text-base font-extrabold text-ink-muted">サービスの内容</p>
          <LandingCaseCard c={landing} />
          <LandingSteps />
          <LandingPrivacyNote />
        </div>
        <InertButton>登録して申し込む</InertButton>
      </Screen>

      <Screen
        id="screen-message"
        label="E"
        title="申込者：紹介メッセージ（LINE・SMS）"
        note="パートナーが紹介URLを送るときの文面です。複数の案件をまとめて紹介した場合は、サービス名が並びます。"
      >
        <div className="p-4">
          <div className="rounded-lg rounded-tl-none bg-surface px-4 py-3 text-sm leading-relaxed text-ink shadow-card">
            {shareLines.map((line, i) =>
              line === landing.title ? (
                <GuideMark key={i} no={26}>
                  <p className="font-bold">{line}</p>
                </GuideMark>
              ) : (
                <p key={i} className="break-all">
                  {line || " "}
                </p>
              ),
            )}
          </div>
        </div>
      </Screen>
    </div>
  );
}
