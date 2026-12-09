import type { Metadata } from "next";

// 広告主(掲載企業)向けの成果確認ページ。メールのリンクから開く。検索エンジンには載せない。
export const metadata: Metadata = {
  title: "成果のご確認｜OPTAS",
  description: "OPTASからのお申し込みについて、成果のご確認・ご回答をお願いします。",
  robots: { index: false, follow: false },
};

export default function OutcomeLayout({ children }: { children: React.ReactNode }) {
  return children;
}
