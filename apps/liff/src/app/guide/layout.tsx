import type { Metadata } from "next";

// 広告主向けの資料(案件情報シートの記入項目と表示箇所)。ログインなしで開ける。検索結果には出さない。
export const metadata: Metadata = {
  title: "案件情報シート 記入項目の表示箇所 | OPTAS",
  robots: { index: false, follow: false },
};

export default function GuideLayout({ children }: { children: React.ReactNode }) {
  return children;
}
