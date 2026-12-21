"use client";

import { useState } from "react";
import type { CasePreviewLinkDto } from "@nesicle/shared";
import { api, ApiError } from "@/lib/api";
import { formatDateTime } from "@/lib/format";
import { Button, Card, ErrorState, Input } from "@/components/ui";

function UrlRow({ label, url, copied, onCopy }: { label: string; url: string; copied: boolean; onCopy: () => void }) {
  return (
    <div>
      <p className="mb-1.5 text-sm font-medium text-ink">{label}</p>
      <div className="flex items-center gap-2">
        <Input readOnly value={url} onFocus={(e) => e.currentTarget.select()} className="min-w-0 flex-1 bg-surface-muted" />
        <Button variant="secondary" onClick={onCopy} className="shrink-0">
          {copied ? "コピーしました" : "コピー"}
        </Button>
        <a
          href={url}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex shrink-0 items-center justify-center rounded-sm bg-surface-muted px-3.5 py-2 text-sm font-medium text-ink transition-colors hover:bg-border"
        >
          開く
        </a>
      </div>
    </div>
  );
}

// 掲載内容のプレビューURL。公開前に、広告主に掲載内容を確認していただくためのもの。
// URLはログインなしで開け、開くたびに保存済みの最新の内容を表示する(紹介・申込はできない)。
// 案件IDを署名した目印だけで、DBには保存しない。期限(30日)が切れたら発行し直す。
export function CasePreviewPanel({ caseId }: { caseId: string }) {
  const [link, setLink] = useState<CasePreviewLinkDto | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);

  async function issue() {
    setError(null);
    setPending(true);
    try {
      setLink(await api.post<CasePreviewLinkDto>(`/api/admin/cases/${caseId}/preview-link`));
      setCopied(null);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "プレビューURLの発行に失敗しました。");
    } finally {
      setPending(false);
    }
  }

  async function copy(url: string) {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(url);
    } catch {
      setError("コピーできませんでした。URLを選択してコピーしてください。");
    }
  }

  return (
    <Card className="mb-4">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-ink">掲載内容のプレビュー（広告主の確認用）</h2>
          <p className="mt-1 text-sm leading-relaxed text-ink-muted">
            保存済みの内容を、パートナー・申込者に表示される画面と同じ形で確認できるURLです。下書きのままでも、ログインなしで開けます（紹介・申込はできません）。
          </p>
        </div>
        <Button variant={link ? "secondary" : "primary"} onClick={issue} disabled={pending} className="shrink-0">
          {pending ? "発行中..." : link ? "URLを発行し直す" : "プレビューURLを発行"}
        </Button>
      </div>
      {error ? (
        <div className="mt-4">
          <ErrorState message={error} />
        </div>
      ) : null}
      {link ? (
        <div className="mt-4 space-y-4 border-t border-border pt-4">
          <div>
            <UrlRow label="プレビューURL（広告主にお送りください）" url={link.url} copied={copied === link.url} onCopy={() => copy(link.url)} />
            <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">
              有効期限：{formatDateTime(link.expiresAt)}（発行から30日）。内容を修正して「変更を保存」すると、同じURLで最新の内容が表示されます。保存していない変更は表示されません。
            </p>
          </div>
          <UrlRow
            label="記入シートの各項目の表示箇所（画面イメージ）"
            url={link.guideUrl}
            copied={copied === link.guideUrl}
            onCopy={() => copy(link.guideUrl)}
          />
        </div>
      ) : null}
    </Card>
  );
}
