"use client";

import { Fragment, useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { BANK_ACCOUNT_TYPE_LABEL_JA, PAYOUT_METHOD_LABEL_JA, PAYOUT_REQUEST_STATUS_LABEL_JA } from "@nesicle/shared";
import { api, apiUrl, ApiError } from "@/lib/api";
import { formatDate, formatDateTime, formatYen, formatYmd, todayJst } from "@/lib/format";
import { Button, EmptyState, ErrorState, Input, LinkButton, LoadingState, PageHeader } from "@/components/ui";
import { ToneBadge } from "@/components/StatusBadge";
import type { PartnerPayoutGroup, PartnerPayoutsResponse, PayoutLine, PayoutRequestListItem } from "@/types/admin";

const KIND_LABEL: Record<PayoutLine["kind"], string> = { REWARD: "成果報酬", ADDITIONAL: "追加報酬", CLAWBACK: "返還" };

function LineTable({ lines }: { lines: PayoutLine[] }) {
  return (
    <table className="w-full text-xs">
      <thead>
        <tr className="text-left text-ink-muted">
          <th className="py-1 pr-3 font-medium">お問い合わせ番号</th>
          <th className="py-1 pr-3 font-medium">内容</th>
          <th className="py-1 pr-3 font-medium">案件・掲載企業</th>
          <th className="py-1 pr-3 font-medium">申込者</th>
          <th className="py-1 pr-3 font-medium">成果発生日</th>
          <th className="py-1 pr-3 font-medium">金額</th>
          <th className="py-1 pr-3 font-medium">広告主の入金</th>
        </tr>
      </thead>
      <tbody>
        {lines.map((l) => (
          <tr key={`${l.kind}-${l.id}`}>
            <td className="py-1 pr-3 tabular-nums">{l.inquiryNumber}</td>
            <td className="py-1 pr-3">
              {KIND_LABEL[l.kind]}
              {l.reason ? `(${l.reason})` : ""}
              {l.overridden ? " ・ 支払予定日を設定済み" : ""}
            </td>
            <td className="py-1 pr-3">
              {l.caseTitle} / {l.companyName}
            </td>
            <td className="py-1 pr-3">{l.applicantName}</td>
            <td className="py-1 pr-3">{formatYmd(l.outcomeDate)}</td>
            <td className="py-1 pr-3">{l.amount === null ? "金額未確定" : formatYen(l.amount)}</td>
            <td className="py-1 pr-3">{l.kind === "CLAWBACK" ? "-" : l.advertiserPaid ? "確認済み" : "入金待ち"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

// 入金待ち・支払予定日が未定の報酬に、支払予定日を設定する(入金確認後)
function WaitingCard({
  partner,
  onDone,
  setError,
}: {
  partner: PartnerPayoutsResponse["waiting"][number];
  onDone: () => void;
  setError: (e: string | null) => void;
}) {
  const [selected, setSelected] = useState<Set<string>>(() => new Set(partner.lines.filter((l) => l.advertiserPaid).map((l) => l.id)));
  const [date, setDate] = useState(todayJst());
  const [busy, setBusy] = useState(false);
  const chosen = partner.lines.filter((l) => selected.has(l.id));
  const unreceived = chosen.some((l) => !l.advertiserPaid);

  async function schedule(allowUnreceived: boolean) {
    const total = chosen.reduce((s, l) => s + (l.amount ?? 0), 0);
    if (
      !window.confirm(
        `${partner.displayName} さんの報酬${chosen.length}件(${formatYen(total)})の支払予定日を ${date.replace(/-/g, "/")} にしますか?パートナーにLINEで通知します。${
          allowUnreceived ? "\n(広告主からの入金が未確認のものを含みます。立替払いになります)" : ""
        }`,
      )
    )
      return;
    setBusy(true);
    setError(null);
    try {
      await api.post("/api/admin/payouts/schedule", {
        userId: partner.userId,
        date,
        applicationIds: chosen.filter((l) => l.kind === "REWARD").map((l) => l.id),
        adjustmentIds: chosen.filter((l) => l.kind === "ADDITIONAL").map((l) => l.id),
        allowUnreceived,
      });
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "更新に失敗しました。");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-3 rounded-lg border border-border bg-surface p-4 shadow-card">
      <div className="flex items-center justify-between">
        <Link href={`/referrers/${partner.userId}`} className="font-medium text-primary hover:underline">
          {partner.displayName}
          {partner.fullName ? `(${partner.fullName})` : ""}
        </Link>
      </div>
      <table className="w-full text-xs">
        <tbody>
          {partner.lines.map((l) => (
            <tr key={`${l.kind}-${l.id}`} className="border-b border-border last:border-0">
              <td className="py-1.5 pr-2">
                <input
                  type="checkbox"
                  checked={selected.has(l.id)}
                  onChange={(e) =>
                    setSelected((prev) => {
                      const next = new Set(prev);
                      if (e.target.checked) next.add(l.id);
                      else next.delete(l.id);
                      return next;
                    })
                  }
                />
              </td>
              <td className="py-1.5 pr-3 tabular-nums">{l.inquiryNumber}</td>
              <td className="py-1.5 pr-3">
                {KIND_LABEL[l.kind]}
                {l.reason ? `(${l.reason})` : ""} ・ {l.caseTitle} / {l.applicantName}
              </td>
              <td className="py-1.5 pr-3">成果発生日 {formatYmd(l.outcomeDate)}</td>
              <td className="py-1.5 pr-3">{formatYen(l.amount)}</td>
              <td className="py-1.5 pr-3">
                {l.advertiserPaid ? <ToneBadge label="入金確認済み" tone="success" /> : <ToneBadge label="入金待ち" tone="warning" />}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="flex flex-wrap items-center gap-2">
        <Input type="date" value={date} min={todayJst()} onChange={(e) => setDate(e.target.value)} className="w-44" />
        <Button onClick={() => void schedule(false)} disabled={busy || chosen.length === 0 || unreceived}>
          選択した報酬の支払予定日を設定
        </Button>
        {unreceived && chosen.length > 0 ? (
          <button
            type="button"
            className="text-xs text-ink-muted underline hover:text-ink"
            onClick={() => void schedule(true)}
            disabled={busy}
          >
            入金待ちを含めて設定する(立替)
          </button>
        ) : null}
      </div>
    </div>
  );
}

// パートナーへの支払。成果発生日の月末で締め、翌月末日(金融機関の休業日なら前営業日)に、パートナーが登録した
// 受取方法で支払う。広告主からの入金確認が前提で、支払期日は自動ではずらさない(入金待ちは運営が支払予定日を設定)。
export default function PayoutsPage() {
  const [data, setData] = useState<PartnerPayoutsResponse | null>(null);
  const [records, setRecords] = useState<PayoutRequestListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const load = useCallback(() => {
    api
      .get<PartnerPayoutsResponse>("/api/admin/payouts")
      .then(setData)
      .catch((err) => setError(err instanceof ApiError ? err.message : "一覧の取得に失敗しました。"));
    api
      .get<PayoutRequestListItem[]>("/api/admin/payout-requests")
      .then(setRecords)
      .catch((err) => setError(err instanceof ApiError ? err.message : "支払記録の取得に失敗しました。"));
  }, []);

  useEffect(load, [load]);

  async function pay(g: PartnerPayoutGroup, includeUnreceived: boolean) {
    const offset = g.offsets.reduce((s, l) => s + -(l.amount ?? 0), 0);
    const amount = includeUnreceived ? g.receivedTotal + g.unreceivedTotal : g.receivedTotal;
    const method = g.method ? PAYOUT_METHOD_LABEL_JA[g.method] : "";
    const message = `${g.displayName} さんに ${formatYen(amount)}${offset ? `(相殺する返還 ${formatYen(offset)} を差し引く場合あり)` : ""} を支払済み(${method})にしますか?パートナーにLINEで通知します。${
      includeUnreceived ? "\n(広告主からの入金が未確認の報酬を含みます。立替払いになります)" : ""
    }`;
    if (!window.confirm(message)) return;
    const key = `${g.userId}|${g.scheduledDate}`;
    setBusyKey(key);
    setError(null);
    try {
      await api.post("/api/admin/payouts/pay", { userId: g.userId, scheduledDate: g.scheduledDate, includeUnreceived });
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "更新に失敗しました。");
    } finally {
      setBusyKey(null);
    }
  }

  async function adjust(id: string, action: "RETURNED" | "OFFSET_ON" | "OFFSET_OFF" | "CANCEL", confirmText: string) {
    if (!window.confirm(confirmText)) return;
    setBusyKey(id);
    setError(null);
    try {
      await api.post(`/api/admin/adjustments/${id}`, { action });
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "更新に失敗しました。");
    } finally {
      setBusyKey(null);
    }
  }

  async function cancel(r: PayoutRequestListItem) {
    if (!window.confirm(`${r.user.displayName} さんへの支払(${formatYen(r.amount)})の記録を取り消しますか?報酬は「確定(未払い)」に戻ります。`)) return;
    setBusyKey(r.id);
    setError(null);
    try {
      await api.post(`/api/admin/payouts/${r.id}/cancel`);
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "取り消しに失敗しました。");
    } finally {
      setBusyKey(null);
    }
  }

  async function payLegacy(id: string) {
    if (!window.confirm("この振込申請を支払済みにしますか?紐づく申込の報酬状況も「支払済み」になります。")) return;
    setBusyKey(id);
    setError(null);
    try {
      await api.post(`/api/admin/payout-requests/${id}/pay`);
      load();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "更新に失敗しました。");
    } finally {
      setBusyKey(null);
    }
  }

  const monthly = (records ?? []).filter((r) => r.scheduledDate);
  const legacy = (records ?? []).filter((r) => !r.scheduledDate);

  return (
    <div className="space-y-8">
      <div>
        <PageHeader title="パートナー支払" actions={<LinkButton href={apiUrl("/api/admin/payouts/export.csv")}>CSVエクスポート</LinkButton>} />
        <p className="mb-4 text-xs leading-relaxed text-ink-muted">
          確定した報酬を、成果発生日の月末で締め、翌月末日(金融機関の休業日の場合は前営業日)に、パートナーが登録した受取方法でお支払いします。同じ日の支払はパートナーごとに合算します。お支払いは広告主からの入金を確認した報酬が対象で(「広告主入金」で確認)、支払期日は自動ではずらしません。入金期日を過ぎても入金がない報酬は「入金待ち」となり、入金確認後に支払予定日を設定します。
        </p>

        {data && data.missingOutcomeDateCount > 0 ? (
          <div className="mb-4 rounded-lg border border-warning bg-warning-soft p-3 text-sm text-warning">
            成果発生日が未設定の確定報酬が{data.missingOutcomeDateCount}件あります(以前の方式で確定したもの)。
            <Link href="/outcomes?missingOutcomeDate=yes" className="ml-1 font-medium underline">
              成果確認
            </Link>
            で成果発生日を入力すると、支払予定に入ります。
          </div>
        ) : null}

        {error ? <ErrorState message={error} /> : null}
        {!error && !data ? <LoadingState /> : null}

        <h2 className="mb-3 mt-2 text-base font-bold text-ink">支払予定</h2>
        {data && data.groups.length === 0 ? <EmptyState message="支払予定の報酬はありません。" /> : null}
        {data && data.groups.length > 0 ? (
          <div className="overflow-x-auto rounded-lg border border-border bg-surface shadow-card">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-surface-muted text-left text-ink-muted">
                  <th className="px-4 py-3 font-medium">支払予定日</th>
                  <th className="px-4 py-3 font-medium">パートナー</th>
                  <th className="px-4 py-3 font-medium">支払予定額</th>
                  <th className="px-4 py-3 font-medium">受取方法・受取先</th>
                  <th className="px-4 py-3 font-medium"></th>
                </tr>
              </thead>
              <tbody>
                {data.groups.map((g) => {
                  const key = `${g.userId}|${g.scheduledDate}`;
                  const expanded = open === key;
                  const offset = g.offsets.reduce((s, l) => s + -(l.amount ?? 0), 0);
                  return (
                    <Fragment key={key}>
                      <tr className="border-b border-border align-top last:border-0">
                        <td className={`whitespace-nowrap px-4 py-3 ${g.overdue ? "font-medium text-danger" : ""}`}>
                          {formatYmd(g.scheduledDate)}
                          {g.overdue ? <div className="text-xs">期日超過</div> : null}
                        </td>
                        <td className="px-4 py-3">
                          <Link href={`/referrers/${g.userId}`} className="whitespace-nowrap font-medium text-primary hover:underline">
                            {g.displayName}
                          </Link>
                          {g.fullName ? <div className="text-xs text-ink-muted">{g.fullName}</div> : null}
                          {g.withdrawn ? <ToneBadge label="退会済み" tone="neutral" /> : null}
                          <button type="button" className="mt-1 block text-xs text-primary hover:underline" onClick={() => setOpen(expanded ? null : key)}>
                            明細 {g.lines.length}件 {expanded ? "▲" : "▼"}
                          </button>
                        </td>
                        <td className="px-4 py-3">
                          <div className="text-money">{formatYen(g.receivedTotal + g.unreceivedTotal)}</div>
                          <div className="text-xs text-ink-muted">
                            うち入金確認済み {formatYen(g.receivedTotal)}
                            {g.unreceivedTotal > 0 ? ` / 入金待ち ${formatYen(g.unreceivedTotal)}` : ""}
                          </div>
                          {offset > 0 ? <div className="text-xs text-danger">相殺する返還 −{formatYen(offset)}</div> : null}
                        </td>
                        <td className="px-4 py-3">
                          {g.method ? (
                            <>
                              <div>{PAYOUT_METHOD_LABEL_JA[g.method]}</div>
                              <div className="text-xs text-ink-muted">{g.destination || "受取先が未登録"}</div>
                            </>
                          ) : (
                            <span className="text-danger">受取方法が未登録</span>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-4 py-3">
                          <div className="flex flex-col items-start gap-1.5">
                            <Button onClick={() => void pay(g, false)} disabled={busyKey === key || g.receivedTotal === 0 || !g.method}>
                              支払済みにする
                            </Button>
                            {g.unreceivedTotal > 0 && g.method ? (
                              <button
                                type="button"
                                className="text-xs text-ink-muted underline hover:text-ink"
                                onClick={() => void pay(g, true)}
                                disabled={busyKey === key}
                              >
                                入金待ちも含めて支払う(立替)
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                      {expanded ? (
                        <tr className="border-b border-border bg-surface-muted">
                          <td colSpan={5} className="px-4 py-3">
                            <LineTable lines={[...g.lines, ...g.offsets]} />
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

      {data && data.waiting.length > 0 ? (
        <section>
          <h2 className="mb-1 text-base font-bold text-ink">入金待ち・支払予定日の設定</h2>
          <p className="mb-3 text-xs text-ink-muted">
            広告主の入金期日を過ぎても入金がなかった報酬・追加請求・追加報酬です(パートナーには「支払予定日は未定」と表示しています)。広告主からの入金を確認したら、支払予定日を設定してください。パートナーにLINEで通知します。
          </p>
          <div className="space-y-3">
            {data.waiting.map((w) => (
              <WaitingCard key={w.userId} partner={w} onDone={load} setError={setError} />
            ))}
          </div>
        </section>
      ) : null}

      {data && data.blocked.length > 0 ? (
        <section>
          <h2 className="mb-1 text-base font-bold text-ink">支払の対象外(保留・要確認・金額未確定など)</h2>
          <p className="mb-3 text-xs text-ink-muted">解決すると支払予定に戻ります。申込の詳細は「成果確認」から開いてください。</p>
          <div className="overflow-x-auto rounded-lg border border-border bg-surface p-4 shadow-card">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-ink-muted">
                  <th className="py-1 pr-3 font-medium">お問い合わせ番号</th>
                  <th className="py-1 pr-3 font-medium">案件・掲載企業</th>
                  <th className="py-1 pr-3 font-medium">申込者</th>
                  <th className="py-1 pr-3 font-medium">金額</th>
                  <th className="py-1 pr-3 font-medium">理由</th>
                </tr>
              </thead>
              <tbody>
                {data.blocked.map((l) => (
                  <tr key={`${l.kind}-${l.id}`}>
                    <td className="py-1 pr-3 tabular-nums">
                      <Link href={`/outcomes?q=${encodeURIComponent(l.inquiryNumber)}`} className="text-primary hover:underline">
                        {l.inquiryNumber}
                      </Link>
                    </td>
                    <td className="py-1 pr-3">
                      {l.caseTitle} / {l.companyName}
                    </td>
                    <td className="py-1 pr-3">{l.applicantName}</td>
                    <td className="py-1 pr-3">{l.amount === null ? "金額未確定" : formatYen(l.amount)}</td>
                    <td className="py-1 pr-3 text-warning">{l.blockedReason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {data && data.clawbacks.length > 0 ? (
        <section>
          <h2 className="mb-1 text-base font-bold text-ink">返還(未精算)</h2>
          <p className="mb-3 text-xs text-ink-muted">「相殺する」にした返還は、次回の支払から差し引きます(支払額が足りない場合はその次)。</p>
          <div className="overflow-x-auto rounded-lg border border-border bg-surface p-4 shadow-card">
            <table className="w-full text-xs">
              <thead>
                <tr className="text-left text-ink-muted">
                  <th className="py-1 pr-3 font-medium">パートナー</th>
                  <th className="py-1 pr-3 font-medium">お問い合わせ番号</th>
                  <th className="py-1 pr-3 font-medium">理由</th>
                  <th className="py-1 pr-3 font-medium">金額</th>
                  <th className="py-1 pr-3 font-medium">精算方法</th>
                  <th className="py-1 pr-3 font-medium"></th>
                </tr>
              </thead>
              <tbody>
                {data.clawbacks.flatMap((c) =>
                  c.lines.map((l) => (
                    <tr key={l.id}>
                      <td className="py-1 pr-3">{c.displayName}</td>
                      <td className="py-1 pr-3 tabular-nums">{l.inquiryNumber}</td>
                      <td className="py-1 pr-3">{l.reason}</td>
                      <td className="py-1 pr-3">{formatYen(-(l.amount ?? 0))}</td>
                      <td className="py-1 pr-3">{l.blockedReason ? "返還を待つ" : "次回の支払と相殺"}</td>
                      <td className="space-x-2 py-1 pr-3">
                        <button
                          type="button"
                          className="text-primary underline"
                          disabled={busyKey === l.id}
                          onClick={() =>
                            void adjust(
                              l.id,
                              l.blockedReason ? "OFFSET_ON" : "OFFSET_OFF",
                              l.blockedReason ? "次回の支払と相殺しますか?" : "相殺せず、返還を待ちますか?",
                            )
                          }
                        >
                          {l.blockedReason ? "相殺する" : "相殺しない"}
                        </button>
                        <button
                          type="button"
                          className="text-primary underline"
                          disabled={busyKey === l.id}
                          onClick={() => void adjust(l.id, "RETURNED", "返還を受けたことを記録しますか?")}
                        >
                          返還を受けた
                        </button>
                        <button
                          type="button"
                          className="text-ink-muted underline"
                          disabled={busyKey === l.id}
                          onClick={() => void adjust(l.id, "CANCEL", "この返還の記録を取り消しますか?")}
                        >
                          取り消す
                        </button>
                      </td>
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      <section>
        <h2 className="mb-3 text-base font-bold text-ink">支払記録</h2>
        {records && monthly.length === 0 ? <EmptyState message="まだ支払の記録はありません。" /> : null}
        {monthly.length > 0 ? (
          <div className="overflow-x-auto rounded-lg border border-border bg-surface shadow-card">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-surface-muted text-left text-ink-muted">
                  <th className="px-4 py-3 font-medium">支払日時</th>
                  <th className="px-4 py-3 font-medium">パートナー</th>
                  <th className="px-4 py-3 font-medium">支払予定日</th>
                  <th className="px-4 py-3 font-medium">金額</th>
                  <th className="px-4 py-3 font-medium">受取方法・受取先</th>
                  <th className="px-4 py-3 font-medium">対象</th>
                  <th className="px-4 py-3 font-medium"></th>
                </tr>
              </thead>
              <tbody>
                {monthly.map((r) => (
                  <tr key={r.id} className="border-b border-border align-top last:border-0">
                    <td className="whitespace-nowrap px-4 py-3">{formatDateTime(r.paidAt)}</td>
                    <td className="px-4 py-3">
                      <Link href={`/referrers/${r.user.id}`} className="whitespace-nowrap font-medium text-primary hover:underline">
                        {r.user.displayName}
                      </Link>
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">{formatYmd(r.scheduledDate)}</td>
                    <td className="px-4 py-3 text-money">{formatYen(r.amount)}</td>
                    <td className="px-4 py-3">
                      <div>{PAYOUT_METHOD_LABEL_JA[r.method]}</div>
                      <div className="text-xs text-ink-muted">{r.destination}</div>
                    </td>
                    <td className="px-4 py-3 text-xs text-ink-muted">
                      {r.applications.map((a) => a.case.title).join(" / ")}
                      {r.adjustments.length
                        ? ` ・ ${r.adjustments.map((x) => (x.type === "ADDITIONAL" ? `追加報酬 ${formatYen(x.amount)}` : `返還の相殺 −${formatYen(x.amount)}`)).join(" / ")}`
                        : ""}
                    </td>
                    <td className="px-4 py-3">
                      <button type="button" className="text-xs text-ink-muted underline hover:text-ink" onClick={() => void cancel(r)} disabled={busyKey === r.id}>
                        取り消す
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : null}
      </section>

      {legacy.length > 0 ? (
        <section>
          <h2 className="mb-1 text-base font-bold text-ink">以前の振込申請</h2>
          <p className="mb-3 text-xs text-ink-muted">振込申請は廃止しました。以前に申請されたもので未払いのものは、ここから支払済みにできます。</p>
          <div className="overflow-x-auto rounded-lg border border-border bg-surface shadow-card">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-border bg-surface-muted text-left text-ink-muted">
                  <th className="px-4 py-3 font-medium">紹介者</th>
                  <th className="px-4 py-3 font-medium">金額</th>
                  <th className="px-4 py-3 font-medium">振込先</th>
                  <th className="px-4 py-3 font-medium">対象申込</th>
                  <th className="px-4 py-3 font-medium">状態</th>
                  <th className="px-4 py-3 font-medium">申請日</th>
                  <th className="px-4 py-3 font-medium">支払日</th>
                  <th className="px-4 py-3 font-medium"></th>
                </tr>
              </thead>
              <tbody>
                {legacy.map((r) => {
                  const bank = r.user.referrerProfile?.bankAccount;
                  return (
                    <tr key={r.id} className="border-b border-border last:border-0">
                      <td className="px-4 py-3">
                        <Link href={`/referrers/${r.user.id}`} className="font-medium text-primary hover:underline">
                          {r.user.displayName}
                        </Link>
                      </td>
                      <td className="px-4 py-3 text-money">{formatYen(r.amount)}</td>
                      <td className="px-4 py-3">
                        {bank ? (
                          <div className="leading-relaxed">
                            <div>
                              {bank.bankName} {bank.branchName}
                            </div>
                            <div className="text-ink-muted">
                              {BANK_ACCOUNT_TYPE_LABEL_JA[bank.accountType]} {bank.accountNumber} / {bank.accountHolder}
                            </div>
                          </div>
                        ) : (
                          <span className="text-danger">口座未登録</span>
                        )}
                      </td>
                      <td className="px-4 py-3 text-ink-muted">{r.applications.map((a) => a.case.title).join(" / ")}</td>
                      <td className="px-4 py-3">{PAYOUT_REQUEST_STATUS_LABEL_JA[r.status]}</td>
                      <td className="px-4 py-3">{formatDate(r.requestedAt)}</td>
                      <td className="px-4 py-3">{r.paidAt ? formatDateTime(r.paidAt) : "-"}</td>
                      <td className="px-4 py-3">
                        {r.status === "PENDING" ? (
                          <Button onClick={() => void payLegacy(r.id)} disabled={busyKey === r.id}>
                            {busyKey === r.id ? "処理中..." : "支払済みにする"}
                          </Button>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </div>
  );
}
