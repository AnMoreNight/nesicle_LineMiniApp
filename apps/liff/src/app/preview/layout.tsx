import type { Metadata } from "next";

// 広告主向けの掲載内容のプレビュー(URLを知っている方だけが開ける)。検索結果には出さない。
export const metadata: Metadata = {
  title: "掲載内容のプレビュー | OPTAS",
  robots: { index: false, follow: false },
};

export default function PreviewLayout({ children }: { children: React.ReactNode }) {
  return children;
}
