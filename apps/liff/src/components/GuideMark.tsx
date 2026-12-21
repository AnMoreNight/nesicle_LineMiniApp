"use client";

import { createContext, useContext, type ReactNode } from "react";
import clsx from "clsx";

// 案件情報の記入シート(Googleスプレッドシート)の項目番号を、画面の表示箇所に重ねて示す。
// 画面イメージ(/guide/case-sheet)とプレビュー(/preview/...)の中でだけ番号を出し、
// 通常の画面では何も変えない(ShowGuideNumbers がなければ、子要素をそのまま返す)。
const GuideContext = createContext(false);

export function ShowGuideNumbers({ on, children }: { on: boolean; children: ReactNode }) {
  return <GuideContext.Provider value={on}>{children}</GuideContext.Provider>;
}

// 番号: 数字はシート「案件」のNo.、"企業1" のように「企業」で始まるものはシート「掲載企業」のNo.
export type GuideNo = number | `企業${number}`;

export function GuideBadge({ no }: { no: GuideNo }) {
  const company = typeof no === "string";
  return (
    <span
      className={clsx(
        "whitespace-nowrap rounded-full px-1.5 py-px text-[11px] font-bold leading-4 text-white shadow",
        company ? "bg-blue-600" : "bg-rose-600",
      )}
    >
      {company ? `企業No.${no.slice(2)}` : `No.${no}`}
    </span>
  );
}

export function GuideMark({
  no,
  children,
  inline = false,
}: {
  no: GuideNo | GuideNo[];
  children: ReactNode;
  // バッジなど横に並ぶ小さな要素
  inline?: boolean;
}) {
  const on = useContext(GuideContext);
  if (!on) return <>{children}</>;
  const list = Array.isArray(no) ? no : [no];
  const outline = "rounded-[6px] outline outline-2 outline-offset-2 outline-rose-500/60";
  const badges = list.map((n) => <GuideBadge key={String(n)} no={n} />);
  if (inline) {
    return (
      <span className={clsx("relative inline-flex", outline)}>
        {children}
        <span className="pointer-events-none absolute -right-2 -top-3 z-10 flex gap-0.5">{badges}</span>
      </span>
    );
  }
  // 縦に並ぶ項目: 番号が上の項目の文字に重ならないよう、番号の分の間(pt-4)をあける。
  // 番号も外枠の中に入れて、印刷(PDF)で番号と項目が別のページに分かれないようにする。
  return (
    <div className="relative !mt-1 break-inside-avoid pt-4">
      <span className="pointer-events-none absolute -right-2 top-0 z-10 flex gap-0.5">{badges}</span>
      {/* 中の要素の上の余白は、外枠の間に置き換える(余白があると番号と項目が離れる) */}
      <div className={clsx(outline, "[&>*]:!mt-0")}>{children}</div>
    </div>
  );
}
