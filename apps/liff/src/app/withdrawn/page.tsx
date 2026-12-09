"use client";

import { OperatorInfo } from "@/components/OperatorInfo";
import { btnOutline } from "@/lib/ui";
import clsx from "clsx";

// 退会の完了画面。ここではログインし直さない(セッションの処理から除いている)。
async function closeApp() {
  try {
    const liff = (await import("@line/liff")).default;
    if (liff.isInClient()) {
      liff.closeWindow();
      return;
    }
  } catch {
    // LINEの外では、そのまま閉じる
  }
  window.close();
}

export default function WithdrawnPage() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-4 px-6 text-center">
      <p className="text-xl font-extrabold">退会しました</p>
      <p className="text-sm leading-relaxed text-ink-muted">
        OPTASをご利用いただき、ありがとうございました。
        <br />
        もう一度ご利用になる場合は、LINEミニアプリを開いて、利用規約への同意から登録してください。
      </p>
      <button type="button" className={clsx(btnOutline, "w-full max-w-xs")} onClick={() => void closeApp()}>
        閉じる
      </button>
      <OperatorInfo className="pt-4" />
    </main>
  );
}
