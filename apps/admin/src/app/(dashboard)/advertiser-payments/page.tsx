"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import { api, apiUrl, ApiError } from "@/lib/api";
import { formatDateTime, formatMonth, formatYen, formatYmd } from "@/lib/format";
import { Button, EmptyState, ErrorState, Input, LinkButton, LoadingState, PageHeader, Select } from "@/components/ui";
import { ToneBadge } from "@/components/StatusBadge";
import type { AdvertiserPaymentGroup, AdvertiserPaymentsResponse } from "@/types/admin";

const KIND_LABEL: Record<AdvertiserPaymentGroup["kind"], string> = { REGULAR: "毎月の請求", EXTRA: "追加請求", ADDITIONAL: "追加報酬" };

// 広告主(掲載企業)からの入金の管理。成果発生日の月末で締め、翌月20日(金融機関の休業日なら前営業日)までに入金
// (広告主向け利用規約 第7条第6項)。期日を過ぎてから判明した成果は追加請求として別の期日で請求する。
export default function AdvertiserPaymentsPage() {
  const [data, setData] = useState<AdvertiserPaymentsResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [month, setMonth] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [extraDue, setExtraDue] = useState<Record<string, string>>({});

  const load = useCallback(() => {
    setError(null);
    api
      .get<AdvertiserPaymentsResponse>(`/api/admin/advertiser-payments${month ? `?month=${month}` : ""}`)
      .then(setData)
      .catch((err) => setError(err instanceof ApiError ? err.message : "一覧の取得に失敗しました。"));
  }, [month]);

  useEffect(load, [load]);

  const groupBody = (g: AdvertiserPaymentGroup) => ({
    kind: g.kind,
    companyId: g.companyId,
    closingMonth: g.closingMonth,
    dueDate: g.kind === "REGULAR" ? null : g.dueDate,
  });

  async function act(g: AdvertiserPaymentGroup, action: "receive" | "unreceive") {
    const label = `${g.companyName}(${g.closingMonth ? `${formatMonth(g.closingMonth)}締め・` : ""}${KIND_LABEL[g.kind]})`;
    const unreceived = g.amount - g.receivedAmount;
    const message =
      action === "receive"
        ? `${label}の入金 ${formatYen(unreceived)} を確認済みにしますか?`
        : `${label}の入金確認を取り消しますか?パートナーへ支払済みの分は取り消されません。`;
    if (!window.confirm(message)) return;
    setBusyKey(g.key);
    setError(null);
    try {
      await api.post(`/api/admin/advertiser-payments/${action}`, groupBody(g));
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "更新に失敗しました。");
    } finally {
      setBusyKey(null);
    }
  }

  async function makeExtra(g: AdvertiserPaymentGroup) {
    const lateIds = g.lines.filter((l) => l.late && l.kind === "REWARD").map((l) => l.applicationId);
    const due = extraDue[g.key] || data?.nextDueDate || "";
    if (!due) return;
    if (!window.confirm(`入金期日を過ぎてから判明した${lateIds.length}件を、追加請求(期日 ${due.replace(/-/g, "/")})にしますか?`)) return;
    setBusyKey(g.key);
    setError(null);
    try {
      await api.post("/api/admin/advertiser-payments/extra-billing", { applicationIds: lateIds, dueDate: due });
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "更新に失敗しました。");
    } finally {
      setBusyKey(null);
    }
  }

  return (
    <div>
      <PageHeader
        title="広告主入金"
        actions={<LinkButton href={apiUrl("/api/admin/advertiser-payments/export.csv", { month: month || undefined })}>CSVエクスポート</LinkButton>}
      />
      <p className="mb-4 text-xs leading-relaxed text-ink-muted">
        成果発生日の月末で締め、翌月20日(金融機関の休業日の場合は前営業日)までに広告主から入金されます。入金期日を過ぎてから判明した成果は「追加請求」として別の期日で請求します(支払期日は自動ではずらしません)。後から確定した追加報酬も期日を決めて請求します。金額は成果報酬のみで、利用料金・消費税は含みません。入金を確認した報酬から、パートナーへの支払ができるようになります。
      </p>

      <div className="mb-4 flex flex-wrap gap-3">
        <Select value={month} onChange={(e) => setMonth(e.target.value)} className="w-auto">
          <option value="">すべての締め月</option>
          {(data?.months ?? []).map((m) => (
            <option key={m} value={m}>
              {formatMonth(m)}締め
            </option>
          ))}
        </Select>
      </div>

      {error ? <ErrorState message={error} /> : null}
      {!error && !data ? <LoadingState /> : null}
      {data && data.groups.length === 0 ? (
        <EmptyState message="確定した成果はまだありません。成果が確定すると、成果発生日の月ごとにここに表示されます。" />
      ) : null}

      {data && data.groups.length > 0 ? (
        <div className="overflow-x-auto rounded-lg border border-border bg-surface shadow-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-surface-muted text-left text-ink-muted">
                <th className="px-4 py-3 font-medium">締め月・区分</th>
                <th className="px-4 py-3 font-medium">掲載企業</th>
                <th className="px-4 py-3 font-medium">件数</th>
                <th className="px-4 py-3 font-medium">成果報酬合計</th>
                <th className="px-4 py-3 font-medium">入金期日</th>
                <th className="px-4 py-3 font-medium">入金状況</th>
                <th className="px-4 py-3 font-medium"></th>
              </tr>
            </thead>
            <tbody>
              {data.groups.map((g) => {
                const expanded = open === g.key;
                const canUnreceive = g.lines.some((l) => l.advertiserPaidAt && !l.paid);
                return (
                  <Fragment key={g.key}>
                    <tr className="border-b border-border align-top last:border-0">
                      <td className="whitespace-nowrap px-4 py-3">
                        {g.closingMonth ? formatMonth(g.closingMonth) : "-"}
                        <div className="text-xs text-ink-muted">
                          {KIND_LABEL[g.kind]}
                          {g.kind === "REGULAR" && !g.closed ? "・締め前" : ""}
                        </div>
                      </td>
                      <td className="px-4 py-3">
                        <div className="font-medium text-ink">{g.companyName}</div>
                        <div className="text-xs text-ink-muted">{g.contactEmail || "メール未登録"}</div>
                      </td>
                      <td className="px-4 py-3">
                        <button type="button" className="text-primary hover:underline" onClick={() => setOpen(expanded ? null : g.key)}>
                          {g.count}件 {expanded ? "▲" : "▼"}
                        </button>
                        {g.pendingCount > 0 ? <div className="text-xs text-warning">金額未確定 {g.pendingCount}件</div> : null}
                      </td>
                      <td className="px-4 py-3 text-money">{formatYen(g.amount)}</td>
                      <td className={`whitespace-nowrap px-4 py-3 ${g.overdue ? "font-medium text-danger" : ""}`}>
                        {formatYmd(g.dueDate)}
                        {g.overdue ? <div className="text-xs">期日超過</div> : null}
                      </td>
                      <td className="px-4 py-3">
                        {g.status === "RECEIVED" ? (
                          <ToneBadge label="入金済み" tone="success" />
                        ) : g.status === "PARTIAL" ? (
                          <ToneBadge label={`一部入金 ${formatYen(g.receivedAmount)}`} tone="warning" />
                        ) : (
                          <ToneBadge label="未入金" tone={g.overdue ? "danger" : "neutral"} />
                        )}
                        {g.lastReceivedAt ? <div className="mt-1 text-xs text-ink-muted">確認 {formatDateTime(g.lastReceivedAt)}</div> : null}
                        {g.lateCount > 0 ? (
                          <div className="mt-1 text-xs text-warning">期日後に判明 {g.lateCount}件(追加請求が必要)</div>
                        ) : null}
                      </td>
                      <td className="whitespace-nowrap px-4 py-3">
                        <div className="flex flex-col items-start gap-1.5">
                          {g.status !== "RECEIVED" && g.amount > 0 ? (
                            <Button onClick={() => void act(g, "receive")} disabled={busyKey === g.key}>
                              入金を確認した
                            </Button>
                          ) : null}
                          {g.lateCount > 0 ? (
                            <div className="flex items-center gap-1">
                              <Input
                                type="date"
                                value={extraDue[g.key] ?? data.nextDueDate}
                                onChange={(e) => setExtraDue((prev) => ({ ...prev, [g.key]: e.target.value }))}
                                className="w-36 !py-1 text-xs"
                              />
                              <button
                                type="button"
                                className="text-xs text-primary underline"
                                onClick={() => void makeExtra(g)}
                                disabled={busyKey === g.key}
                              >
                                追加請求にする
                              </button>
                            </div>
                          ) : null}
                          {canUnreceive ? (
                            <button
                              type="button"
                              className="text-xs text-ink-muted underline hover:text-ink"
                              onClick={() => void act(g, "unreceive")}
                              disabled={busyKey === g.key}
                            >
                              入金確認を取り消す
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                    {expanded ? (
                      <tr className="border-b border-border bg-surface-muted">
                        <td colSpan={7} className="px-4 py-3">
                          <table className="w-full text-xs">
                            <thead>
                              <tr className="text-left text-ink-muted">
                                <th className="py-1 pr-3 font-medium">お問い合わせ番号</th>
                                <th className="py-1 pr-3 font-medium">案件</th>
                                <th className="py-1 pr-3 font-medium">申込者</th>
                                <th className="py-1 pr-3 font-medium">パートナー</th>
                                <th className="py-1 pr-3 font-medium">成果発生日</th>
                                <th className="py-1 pr-3 font-medium">成果報酬</th>
                                <th className="py-1 pr-3 font-medium">入金確認</th>
                              </tr>
                            </thead>
                            <tbody>
                              {g.lines.map((l) => (
                                <tr key={`${l.kind}-${l.id}`}>
                                  <td className="py-1 pr-3 tabular-nums">{l.inquiryNumber}</td>
                                  <td className="py-1 pr-3">
                                    {l.caseTitle}
                                    {l.reason ? `(追加報酬: ${l.reason})` : ""}
                                    {l.late ? <span className="ml-1 text-warning">期日後に判明</span> : null}
                                  </td>
                                  <td className="py-1 pr-3">{l.applicantName}</td>
                                  <td className="py-1 pr-3">{l.referrerName}</td>
                                  <td className="py-1 pr-3">{formatYmd(l.outcomeDate)}</td>
                                  <td className="py-1 pr-3">{l.amount === null ? "金額未確定" : formatYen(l.amount)}</td>
                                  <td className="py-1 pr-3">{l.advertiserPaidAt ? formatDateTime(l.advertiserPaidAt) : "未確認"}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
