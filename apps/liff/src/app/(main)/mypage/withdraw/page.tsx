"use client";

import { useState } from "react";
import Link from "next/link";
import type { WithdrawalStatusDto } from "@nesicle/shared";
import { PageHeader } from "@/components/PageHeader";
import { PageSpinner } from "@/components/Spinner";
import { useApiGet } from "@/lib/useApiGet";
import { api, ApiError } from "@/lib/api";
import { btnPrimary, card } from "@/lib/ui";
import clsx from "clsx";

const BLOCKER_TEXT: Record<WithdrawalStatusDto["blockers"][number]["kind"], (n: number) => string> = {
  UNCONFIRMED_OUTCOMES: (n) => `成果がまだ確定していない紹介が${n}件あります`,
  UNPAID_REWARDS: (n) => `お支払い前の報酬が${n}件あります`,
  OPEN_CLAWBACKS: (n) => `返還をお願いしている報酬が${n}件あります`,
};

// 退会(パートナー向け利用規約 第13条第3項)。未確定の成果・未払いの報酬がある間は退会できない。
export default function WithdrawPage() {
  const { data, loading } = useApiGet<WithdrawalStatusDto>("/api/me/withdrawal");
  const [agreed, setAgreed] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleWithdraw() {
    setSubmitting(true);
    setError(null);
    try {
      await api.post("/api/me/withdraw");
      // 完了画面はログインし直さない(開いたままだと再登録になるため)
      window.location.replace("/withdrawn");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "退会の手続きに失敗しました。");
      setSubmitting(false);
    }
  }

  if (loading || !data) return <PageSpinner />;

  return (
    <div>
      <PageHeader title="退会について" />
      <main className="space-y-4 px-5 py-5">
        {!data.canWithdraw ? (
          <>
            <div className={clsx(card, "space-y-2 border-warning/40 bg-warning-soft")}>
              <p className="text-base font-bold text-warning">現在は退会できません</p>
              <ul className="list-disc space-y-1 pl-5 text-sm text-warning">
                {data.blockers.map((b) => (
                  <li key={b.kind}>{BLOCKER_TEXT[b.kind](b.count)}</li>
                ))}
              </ul>
            </div>
            <p className="text-sm leading-relaxed text-ink-muted">
              未確定の成果や、お支払い前の報酬がある間は退会できません(利用規約 第13条第3項)。成果の確定と報酬のお支払いが終わってから、もう一度お手続きください。
            </p>
            <Link href="/progress" className="block text-center text-sm font-bold text-primary">
              紹介状況を見る
            </Link>
          </>
        ) : (
          <>
            <div className={clsx(card, "space-y-2 text-sm leading-relaxed text-ink")}>
              <p className="text-base font-bold">退会すると</p>
              <ul className="list-disc space-y-1 pl-5">
                <li>発行した紹介URLは使えなくなります。</li>
                <li>プロフィールと報酬の受取方法の登録は削除されます。</li>
                <li>お支払いの記録など、法令等で保存が必要な情報は一定期間保管します。</li>
                <li>もう一度LINEミニアプリを開くと、利用規約への同意から登録し直しになります。</li>
              </ul>
            </div>
            <label className="flex items-start gap-2 text-sm text-ink">
              <input type="checkbox" className="mt-1" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
              <span>上記を確認しました</span>
            </label>
            {error && <p className="text-sm font-bold text-danger">{error}</p>}
            <button
              type="button"
              className={clsx(btnPrimary, "w-full !bg-danger")}
              disabled={!agreed || submitting}
              onClick={() => void handleWithdraw()}
            >
              {submitting ? "手続き中…" : "退会する"}
            </button>
          </>
        )}
      </main>
    </div>
  );
}
