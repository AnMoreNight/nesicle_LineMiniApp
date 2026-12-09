"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { PageSpinner } from "@/components/Spinner";

// 以前の「振込先口座」画面。受取方法(銀行振込・デジタルギフト)の登録画面にまとめたので、そちらへ移る。
export default function BankAccountRedirectPage() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/mypage/payout");
  }, [router]);
  return <PageSpinner />;
}
