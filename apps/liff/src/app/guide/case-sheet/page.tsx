"use client";

import { useState, type ReactNode } from "react";
import { describeReward, type CaseDetailDto, type CaseSummaryDto } from "@nesicle/shared";
import { CaseCard } from "@/components/CaseCard";
import { CaseScreens, GuideToggle, type CaseScreensData } from "@/components/CaseScreens";
import { GuideBadge, GuideMark, ShowGuideNumbers, type GuideNo } from "@/components/GuideMark";
import { OperatorInfo } from "@/components/OperatorInfo";
import { card } from "@/lib/ui";

// 案件情報の記入シート(Googleスプレッドシート「掲載企業」「案件」「個別取引条件」)の各項目が、アプリのどこに表示されるかの画面イメージ。
// 広告主にシートと一緒に共有していただく(ログインなし)。表示内容はシートの記入例。
// シートの項目(番号・名称)を変えたときは、ここの番号と下の表もそろえる。

const COMPANY = "株式会社サンプル引越センター";

const SAMPLE_DETAIL: CaseDetailDto = {
  id: "sample",
  title: "引越し予定の知人を紹介して15,000円",
  category: "引越し",
  area: "関西（大阪・京都・兵庫・奈良）",
  summary: "関西で引越しを予定している方をご紹介ください。お見積もりは無料です。",
  rewardLabel: "1件につき15,000円",
  rewardAmount: 15000,
  status: "PUBLISHED",
  companyName: COMPANY,
  rewardType: "FIXED",
  rewardRateBp: null,
  rewardBaseLabel: "",
  rewardBaseTaxMode: null,
  description:
    "関西エリアの個人のお引越しに対応しています。お申し込み後、担当者からお電話でご連絡し、無料でお見積もりします。ご紹介の際は、引越しの時期と移動先を先に確認していただくとスムーズです。",
  eligibilityNotes: "関西エリアで引越しを予定している個人の方",
  ineligibleNotes: "法人の引越し、見積もり依頼済みの方、申込後のキャンセルは対象外です。",
  rewardTimingNotes: "引越し作業の完了をもって成果とします。見積もりのみの場合は成果になりません。",
  providerUrl: "https://www.example.co.jp/",
};

const SAMPLE: CaseScreensData = {
  detail: SAMPLE_DETAIL,
  linkCase: {
    ...SAMPLE_DETAIL,
    recipientTitle: "お引越しの無料お見積もり",
    listingEndDate: "2027-03-31",
    inspectionDeadline: "紹介した方が引っ越しを完了した日から3日経過した日",
    approvalDays: 3,
    outcomePoint: "引越し作業の完了日",
  },
  landing: {
    id: "sample",
    title: "お引越しの無料お見積もり",
    category: SAMPLE_DETAIL.category,
    area: SAMPLE_DETAIL.area,
    companyName: COMPANY,
    description: "関西エリアのお引越しに対応。お見積もりは無料で、ご希望の日程に合わせてご提案します。",
    providerUrl: SAMPLE_DETAIL.providerUrl,
  },
  digitalGiftEnabled: false,
};

// 割合報酬の場合の表示例(No.10〜12)
const SAMPLE_PERCENTAGE: CaseSummaryDto = {
  id: "sample-percentage",
  title: "家の売却を検討している方を紹介して仲介手数料の10%",
  category: "不動産",
  area: "首都圏",
  summary: "ご自宅の売却を検討している方をご紹介ください。査定は無料です。",
  rewardLabel: "仲介手数料の10%",
  rewardAmount: 0,
  status: "PUBLISHED",
  companyName: "株式会社サンプル不動産",
  rewardType: "PERCENTAGE",
  rewardRateBp: 1000,
  rewardBaseLabel: "仲介手数料",
  rewardBaseTaxMode: "TAX_EXCLUDED",
};

// 画面A〜Eにない表示箇所や、画面には表示されない項目(シートの「表示される箇所」と同じ内容にする)
const OTHER_PLACES: [GuideNo[], string, ReactNode][] = [
  [[1], "掲載企業", "選んだ掲載企業の企業名（企業No.1）が表示されます。"],
  [[2], "カテゴリ", "画面A・B・Dのほか、パートナーの案件一覧の絞り込み（カテゴリのボタン）。表記が違うと、別のカテゴリとして表示されます。"],
  [[3], "案件タイトル（紹介者向け）", "画面A〜Cのほか、パートナーの紹介URLの一覧・紹介状況・報酬、LINE通知、広告主へのメール・回答ページ。"],
  [[7], "成果報酬", "固定金額の場合はNo.8・9、割合の場合はNo.10〜12が表示されます（割合の表示例は、上の「割合報酬の場合」）。"],
  [[8], "報酬表示ラベル", "固定金額の場合は、報酬額の横に（ ）で表示されます。割合の場合は管理画面のみです。"],
  [[10, 11, 12], "割合・算定対象・算定対象の金額", "画面A〜Cの報酬（上の「割合報酬の場合」）のほか、広告主への回答ページ（No.11・12はメールにも）。"],
  [[17], "承認期限（日数）", "パートナーの紹介状況（承認期限の日付）、広告主へのメール・回答ページ。No.18が空欄の場合は、画面Cの⑥の日数にも使います。"],
  [[19, 20, 21, 22, 23], "進捗確認の自動通知", "画面には表示されません（確認の通知を送る時期・回数）。"],
  [[25], "アプリにWebサイトURLを表示する", "No.24の表示・非表示を切り替えます。「表示しない」の場合、画面B・DにURLは表示されません。"],
  [[26], "サービス名", "画面D・Eのほか、申込の確認・完了画面、申込者への受付メール。空欄の場合は「（企業名）の（カテゴリ）サービス」と表示されます。"],
  [[27], "サービスの説明", "空欄の場合は、定型の案内文が表示されます。"],
  [["企業1"], "企業名", "画面B〜Dのほか、申込の確認・完了画面、受付メール、広告主へのメール・回答ページ。"],
  [["企業2"], "担当者名", "広告主へのメールの宛名（「様」は自動で付きます）。"],
  [["企業3"], "担当者メール", "画面には表示されません（広告主へのメールの送信先）。"],
  [["企業4", "企業5"], "担当者電話番号・備考", "管理画面のみ。"],
];

function Heading({ children }: { children: ReactNode }) {
  return <p className="text-base font-extrabold">{children}</p>;
}

export default function CaseSheetGuidePage() {
  const [numbers, setNumbers] = useState(true);

  return (
    <div className="px-5 pb-12 pt-6">
      <p className="text-center text-xl font-extrabold">OPTAS</p>

      <section className="mt-4 rounded-lg border border-border bg-surface px-4 py-4">
        <p className="text-lg font-extrabold leading-snug">案件情報シート 記入項目の表示箇所（画面イメージ）</p>
        <p className="mt-1.5 text-sm leading-relaxed text-ink-muted">
          案件情報の記入シートの各項目が、アプリのどの画面のどこに表示されるかを示しています。画面内の番号は、シートの「No.」です。表示内容は、シートの記入例です。
        </p>
        <ul className="mt-3 space-y-1 border-t border-border pt-3 text-sm">
          {[
            ["#screen-card", "A", "パートナー：案件カード"],
            ["#screen-detail", "B", "パートナー：案件詳細"],
            ["#screen-terms", "C", "パートナー：取引条件（紹介URLの「詳細」）"],
            ["#screen-landing", "D", "申込者：申込ページ"],
            ["#screen-message", "E", "申込者：紹介メッセージ（LINE・SMS）"],
            ["#other-places", "", "画面A〜E以外の表示箇所と補足"],
          ].map(([href, label, title]) => (
            <li key={href}>
              <a href={href} className="font-bold text-primary underline">
                {label ? `${label}. ` : ""}
                {title}
              </a>
            </li>
          ))}
        </ul>
      </section>

      <section className={`${card} mt-4 break-inside-avoid space-y-1.5 text-sm leading-relaxed`}>
        <Heading>丸数字（①〜⑧）について</Heading>
        <p>
          シートの「表示される箇所」にある「取引条件③」などの丸数字は、<span className="font-bold">画面C（取引条件）の見出しの番号</span>
          です。たとえば「取引条件③」は、画面Cの「③ 特定受託事業者の給付の内容」の中に表示されます。
        </p>
        <p className="text-xs text-ink-muted">
          取引条件は、フリーランス法（特定受託事業者に係る取引の適正化等に関する法律）第3条により、パートナーに明示する事項です。
        </p>
      </section>

      <div className="mt-4 print:hidden">
        <GuideToggle on={numbers} onChange={setNumbers} />
      </div>

      <ShowGuideNumbers on={numbers}>
        <div className="mt-6">
          <CaseScreens data={SAMPLE} />
        </div>

        <section className="mt-8 space-y-2.5">
          <Heading>割合報酬の場合（No.10〜12）</Heading>
          <p className="text-xs leading-relaxed text-ink-muted">
            成果報酬（No.7）が「算定対象の金額に対する割合」の場合、案件カード・案件詳細の報酬はこのように表示されます。
          </p>
          <div className="break-inside-avoid rounded-lg border-2 border-stone-300 bg-bg p-4">
            <CaseCard item={SAMPLE_PERCENTAGE} detailHref="#screen-detail" />
            <div className="mt-4 rounded-md bg-surface px-3 py-2.5 text-sm">
              <p className="text-xs font-bold text-ink-muted">画面C ⑦ 報酬の額（成果1件につき）</p>
              <GuideMark no={[10, 11, 12]}>
                <p className="mt-1">{describeReward(SAMPLE_PERCENTAGE)}</p>
              </GuideMark>
            </div>
          </div>
        </section>
      </ShowGuideNumbers>

      <section id="other-places" className="mt-8 scroll-mt-4 space-y-2.5">
        <Heading>画面A〜E以外の表示箇所と補足</Heading>
        <div className="divide-y divide-border rounded-lg border border-border bg-surface">
          {OTHER_PLACES.map(([nos, name, text]) => (
            <div key={nos.join(",")} className="break-inside-avoid px-3 py-2.5 text-sm leading-relaxed">
              <p className="flex flex-wrap items-center gap-1">
                {nos.map((n) => (
                  <GuideBadge key={String(n)} no={n} />
                ))}
                <span className="ml-0.5 font-bold">{name}</span>
              </p>
              <p className="mt-0.5 text-ink-muted">{text}</p>
            </div>
          ))}
        </div>
        <p className="text-xs leading-relaxed text-ink-muted">
          シート「個別取引条件」の項目は、OPTASが管理画面に登録するときに転記します。転記先（シート「案件」のNo.13〜15・17・18、管理画面の「成果地点」、または管理画面のみの備考）は、同シートの「転記先・扱い」に記載しています。成果地点（個別No.1）は、画面Cの⑦の支払期日に表示されます。
        </p>
      </section>

      <OperatorInfo className="mt-10" />
    </div>
  );
}
