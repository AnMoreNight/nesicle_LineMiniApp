"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type { PayoutMethodDto, ReferrerProfileDto } from "@nesicle/shared";
import { BANK_ACCOUNT_TYPE_LABEL_JA, PAYOUT_METHOD_LABEL_JA } from "@nesicle/shared";
import { TopBar } from "@/components/TopBar";
import { IconChevronRight } from "@/components/icons";
import { LegalDocSheet } from "@/components/LegalDocSheet";
import { OperatorInfo } from "@/components/OperatorInfo";
import type { LegalDoc } from "@/lib/viewedDocs";
import { useApiGet } from "@/lib/useApiGet";
import { useSession } from "@/lib/session";
import { card } from "@/lib/ui";
import clsx from "clsx";

function Row({ href, title, value }: { href: string; title: string; value: string }) {
  return (
    <Link href={href} className={clsx(card, "flex items-center justify-between")}>
      <div>
        <p className="text-sm text-ink-muted">{title}</p>
        <p className="mt-0.5 text-base font-bold">{value}</p>
      </div>
      <IconChevronRight className="h-5 w-5 text-ink-muted" />
    </Link>
  );
}

function payoutMethodSummary(p: PayoutMethodDto | null): string {
  if (!p?.method) return "未登録・タップして登録";
  if (p.method === "DIGITAL_GIFT") return `${PAYOUT_METHOD_LABEL_JA.DIGITAL_GIFT} (${p.giftEmail})`;
  const b = p.bankAccount;
  return b
    ? `${PAYOUT_METHOD_LABEL_JA.BANK_TRANSFER}: ${b.bankName} ${b.branchName} (${BANK_ACCOUNT_TYPE_LABEL_JA[b.accountType]})`
    : PAYOUT_METHOD_LABEL_JA.BANK_TRANSFER;
}

export default function MyPage() {
  const { user, logout } = useSession();
  const router = useRouter();
  const { data: profile } = useApiGet<ReferrerProfileDto>("/api/me/profile");
  const { data: payout } = useApiGet<PayoutMethodDto>("/api/me/payout-method");
  const { data: consent } = useApiGet<{ agreed: boolean }>("/api/me/consent");
  // 利用規約・プライバシーポリシーは、同意画面と同じポップアップで表示する
  const [openDoc, setOpenDoc] = useState<LegalDoc | null>(null);

  return (
    <div>
      <TopBar title="マイページ" subtitle={user?.displayName} />
      <main className="space-y-3 px-5 py-5">
        <Row href="/mypage/profile" title="プロフィール" value={profile?.fullName || "未登録・タップして登録"} />
        <Row href="/mypage/payout" title="報酬の受取方法" value={payoutMethodSummary(payout)} />

        <div className={card}>
          <p className="text-sm text-ink-muted">利用規約への同意</p>
          {/* 同意するまではアプリを使えない(同意画面へ案内する)ため、ここでは同意状況の表示のみ */}
          {consent?.agreed ? (
            <p className="mt-0.5 text-base font-bold text-success">同意済みです</p>
          ) : (
            <Link href="/agree" className="mt-0.5 block text-base font-bold text-primary">
              同意画面へ
            </Link>
          )}
          <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2 border-t border-border pt-3 text-sm">
            <button type="button" onClick={() => setOpenDoc("terms")} className="font-bold text-primary">
              利用規約を見る
            </button>
            <button type="button" onClick={() => setOpenDoc("privacy")} className="font-bold text-primary">
              プライバシーポリシーを見る
            </button>
          </div>
        </div>

        <button
          type="button"
          onClick={async () => {
            await logout();
            router.replace("/login");
          }}
          className="w-full rounded-md border border-border py-3 text-sm font-bold text-ink-muted"
        >
          ログアウト
        </button>

        <Link href="/mypage/withdraw" className="block pt-1 text-center text-xs text-ink-muted underline underline-offset-2">
          退会について
        </Link>

        <OperatorInfo className="pt-2" />
      </main>

      {openDoc && <LegalDocSheet doc={openDoc} onClose={() => setOpenDoc(null)} />}
    </div>
  );
}
