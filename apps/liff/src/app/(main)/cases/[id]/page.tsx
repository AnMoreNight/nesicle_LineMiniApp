"use client";

import Link from "next/link";
import { useParams } from "next/navigation";
import type { CaseDetailDto } from "@nesicle/shared";
import { PageHeader } from "@/components/PageHeader";
import { CaseDetailView } from "@/components/CaseDetailView";
import { PageSpinner } from "@/components/Spinner";
import { useApiGet } from "@/lib/useApiGet";
import { btnPrimary } from "@/lib/ui";
import clsx from "clsx";

export default function CaseDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { data: c, loading, error } = useApiGet<CaseDetailDto>(`/api/cases/${id}`);

  if (loading) return <PageSpinner />;
  if (error || !c) {
    return (
      <div>
        <PageHeader title="案件詳細" />
        <p className="px-5 py-10 text-center text-sm text-ink-muted">{error ?? "案件が見つかりません。"}</p>
      </div>
    );
  }

  return (
    <div className="pb-28">
      <PageHeader title="案件詳細" />
      <CaseDetailView c={c} />

      <div className="safe-bottom fixed bottom-0 left-1/2 w-full max-w-[480px] -translate-x-1/2 border-t border-border bg-surface p-3">
        <Link href={`/refer?preselect=${c.id}`} className={clsx(btnPrimary, "block w-full text-center")}>
          この案件を紹介する →
        </Link>
      </div>
    </div>
  );
}
