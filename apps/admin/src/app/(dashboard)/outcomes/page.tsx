"use client";

import { useEffect, useMemo, useState } from "react";
import { OUTCOME_STATUS_LABEL_JA, formatInquiryNumber, type OutcomeStatus } from "@nesicle/shared";
import { api, apiUrl, ApiError } from "@/lib/api";
import { formatDateTime, formatYmd, todayJst } from "@/lib/format";
import { progressStateTone } from "@/lib/progressState";
import { OutcomeStatusBadge, ToneBadge } from "@/components/StatusBadge";
import { EmptyState, ErrorState, Input, LinkButton, LoadingState, PageHeader, Select } from "@/components/ui";
import { ApplicationDrawer } from "@/components/ApplicationDrawer";
import type { ApplicationListItem, CompanyListItem, OutcomeSummaryRow } from "@/types/admin";

const OUTCOME_OPTIONS: OutcomeStatus[] = ["AWAITING_ADVERTISER", "APPROVED", "DEEMED_APPROVED", "REJECTED", "VOIDED", "NOT_REPORTED"];

// 一覧の絞り込み(API の view)
const VIEWS = [
  ["", "すべて"],
  ["open", "未確定"],
  ["unanswered", "未回答"],
  ["longPending", "長期未確定"],
  ["needsReview", "要確認"],
  ["awaiting", "広告主の確認待ち"],
  ["amountPending", "報酬金額未確定"],
  ["duplicates", "重複候補"],
  ["dateMismatch", "成果発生日の相違"],
  ["hold", "支払の留保"],
] as const;
type View = (typeof VIEWS)[number][0];
const VIEW_KEYS = VIEWS.map(([key]) => key) as string[];

// 成果の確認(広告主向け利用規約 第7条第2項)と、成果発生前の進捗の確認の一覧。行をクリックすると、
// 両者の回答・通知の履歴を確認し、代わりに回答を記録したり、承認・否認・要確認の解除などができる。
export default function OutcomesPage() {
  const [applications, setApplications] = useState<ApplicationListItem[] | null>(null);
  const [summary, setSummary] = useState<OutcomeSummaryRow[] | null>(null);
  const [companies, setCompanies] = useState<CompanyListItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [view, setView] = useState<View>("");
  const [outcomeStatus, setOutcomeStatus] = useState("");
  const [companyId, setCompanyId] = useState("");
  const [missingDate, setMissingDate] = useState(false);
  const [qInput, setQInput] = useState("");
  const [q, setQ] = useState("");
  const [selected, setSelected] = useState<ApplicationListItem | null>(null);
  const [ready, setReady] = useState(false);
  const [showSummary, setShowSummary] = useState(true);

  // ダッシュボード・パートナー支払からのリンク(?view=… / ?outcomeStatus=… / ?companyId=… / ?missingOutcomeDate=yes)
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const v = params.get("view");
    if (v && VIEW_KEYS.includes(v)) setView(v as View);
    const status = params.get("outcomeStatus");
    if (status && (OUTCOME_OPTIONS as string[]).includes(status)) setOutcomeStatus(status);
    const company = params.get("companyId");
    if (company) setCompanyId(company);
    if (params.get("missingOutcomeDate") === "yes") setMissingDate(true);
    setReady(true);
  }, []);

  useEffect(() => {
    api
      .get<CompanyListItem[]>("/api/admin/companies")
      .then(setCompanies)
      .catch(() => setCompanies([]));
  }, []);

  useEffect(() => {
    const timer = setTimeout(() => setQ(qInput), 350);
    return () => clearTimeout(timer);
  }, [qInput]);

  const query = useMemo(
    () => ({
      view: view || undefined,
      outcomeStatus: outcomeStatus || undefined,
      companyId: companyId || undefined,
      missingOutcomeDate: missingDate ? "yes" : undefined,
      q: q || undefined,
    }),
    [view, outcomeStatus, companyId, missingDate, q],
  );

  useEffect(() => {
    if (!ready) return;
    setApplications(null);
    setError(null);
    const search = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) if (value) search.set(key, value);
    const qs = search.toString();
    api
      .get<ApplicationListItem[]>(`/api/admin/applications${qs ? `?${qs}` : ""}`)
      .then(setApplications)
      .catch((err) => setError(err instanceof ApiError ? err.message : "一覧の取得に失敗しました。"));
  }, [query, ready]);

  function loadSummary() {
    api
      .get<OutcomeSummaryRow[]>("/api/admin/outcomes/summary")
      .then(setSummary)
      .catch(() => setSummary([]));
  }
  useEffect(loadSummary, []);

  function handleUpdated(updated: ApplicationListItem) {
    setApplications((prev) => (prev ? prev.map((a) => (a.id === updated.id ? updated : a)) : prev));
    setSelected(updated);
    loadSummary();
  }

  const today = todayJst();

  return (
    <div>
      <PageHeader
        title="成果確認"
        actions={<LinkButton href={apiUrl("/api/admin/applications/export.csv", query)}>CSVエクスポート</LinkButton>}
      />
      <p className="mb-4 text-xs leading-relaxed text-ink-muted">
        成果は、広告主の報告・承認、または承認期限までに回答がない場合のみなし承認で確定します(広告主向け利用規約 第7条第2項)。
        どちらからも報告がない申込には、案件ごとの日数で広告主(メール)・パートナー(LINE)に進捗を確認します。回答が食い違うものは「要確認」、
        再通知の上限を超えても回答がないものは「長期未確定」になります(成果未達とは扱いません)。
      </p>

      <div className="mb-3 flex flex-wrap gap-2">
        {VIEWS.map(([key, label]) => (
          <button
            key={key || "all"}
            type="button"
            onClick={() => setView(key)}
            className={`rounded-full border px-3 py-1 text-xs font-medium ${
              view === key ? "border-primary bg-primary-soft text-primary" : "border-border bg-surface text-ink-muted hover:text-ink"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Select value={companyId} onChange={(e) => setCompanyId(e.target.value)} className="w-auto">
          <option value="">すべての掲載企業</option>
          {companies.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </Select>
        <Select value={outcomeStatus} onChange={(e) => setOutcomeStatus(e.target.value)} className="w-auto">
          <option value="">すべての確認状況</option>
          {OUTCOME_OPTIONS.map((s) => (
            <option key={s} value={s}>
              {OUTCOME_STATUS_LABEL_JA[s]}
            </option>
          ))}
        </Select>
        <label className="flex items-center gap-1.5 text-sm text-ink">
          <input type="checkbox" checked={missingDate} onChange={(e) => setMissingDate(e.target.checked)} />
          成果発生日が未設定の確定報酬
        </label>
        <Input
          placeholder="申込者名・お問い合わせ番号で検索"
          value={qInput}
          onChange={(e) => setQInput(e.target.value)}
          className="w-72"
        />
      </div>

      {summary && summary.length > 0 ? (
        <div className="mb-4 rounded-lg border border-border bg-surface shadow-card">
          <button
            type="button"
            className="flex w-full items-center justify-between px-4 py-2.5 text-left text-sm font-medium text-ink"
            onClick={() => setShowSummary((v) => !v)}
          >
            広告主ごとの未確定の件数
            <span className="text-xs text-ink-muted">{showSummary ? "閉じる ▲" : "開く ▼"}</span>
          </button>
          {showSummary ? (
            <div className="overflow-x-auto border-t border-border">
              <table className="w-full text-xs">
                <thead>
                  <tr className="text-left text-ink-muted">
                    <th className="px-4 py-2 font-medium">掲載企業</th>
                    <th className="px-4 py-2 font-medium">成果発生前</th>
                    <th className="px-4 py-2 font-medium">確認待ち</th>
                    <th className="px-4 py-2 font-medium">要確認</th>
                    <th className="px-4 py-2 font-medium">長期未確定</th>
                    <th className="px-4 py-2 font-medium">報酬金額未確定</th>
                    <th className="px-4 py-2 font-medium">重複候補</th>
                  </tr>
                </thead>
                <tbody>
                  {summary.map((row) => (
                    <tr
                      key={row.companyId}
                      onClick={() => setCompanyId(row.companyId === companyId ? "" : row.companyId)}
                      className={`cursor-pointer border-t border-border hover:bg-surface-muted ${
                        row.companyId === companyId ? "bg-primary-soft" : ""
                      }`}
                    >
                      <td className="px-4 py-2 font-medium text-ink">{row.companyName}</td>
                      <td className="px-4 py-2">{row.open}</td>
                      <td className="px-4 py-2">{row.awaiting}</td>
                      <td className={`px-4 py-2 ${row.needsReview ? "font-medium text-danger" : ""}`}>{row.needsReview}</td>
                      <td className={`px-4 py-2 ${row.longPending ? "font-medium text-warning" : ""}`}>{row.longPending}</td>
                      <td className={`px-4 py-2 ${row.amountPending ? "font-medium text-warning" : ""}`}>{row.amountPending}</td>
                      <td className={`px-4 py-2 ${row.duplicates ? "font-medium text-danger" : ""}`}>{row.duplicates}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </div>
      ) : null}

      {error ? <ErrorState message={error} /> : null}
      {!error && !applications ? <LoadingState /> : null}
      {applications && applications.length === 0 ? <EmptyState message="該当する申込がありません。" /> : null}

      {applications && applications.length > 0 ? (
        <div className="overflow-x-auto rounded-lg border border-border bg-surface shadow-card">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-border bg-surface-muted text-left text-ink-muted">
                <th className="whitespace-nowrap px-4 py-3 font-medium">お問い合わせ番号</th>
                <th className="min-w-[11rem] px-4 py-3 font-medium">申込者・案件</th>
                <th className="min-w-[10rem] px-4 py-3 font-medium">進捗の状況</th>
                <th className="whitespace-nowrap px-4 py-3 font-medium">自動通知</th>
                <th className="min-w-[9rem] px-4 py-3 font-medium">パートナーの報告</th>
                <th className="min-w-[9rem] px-4 py-3 font-medium">広告主の回答</th>
                <th className="whitespace-nowrap px-4 py-3 font-medium">成果発生日</th>
                <th className="whitespace-nowrap px-4 py-3 font-medium">承認期限</th>
                <th className="min-w-[8rem] px-4 py-3 font-medium">確認状況</th>
              </tr>
            </thead>
            <tbody>
              {applications.map((a) => {
                const deadline = a.approvalDeadline?.slice(0, 10) ?? null;
                const deadlinePassed = deadline !== null && deadline < today;
                const scheduled = a.advertiserScheduledDate ?? a.partnerScheduledDate;
                return (
                  <tr
                    key={a.id}
                    onClick={() => setSelected(a)}
                    className="cursor-pointer border-b border-border align-top last:border-0 hover:bg-surface-muted"
                  >
                    <td className="whitespace-nowrap px-4 py-3 tabular-nums text-ink-muted">
                      {formatInquiryNumber(a.applicant.inquiryNumber, a.inquirySeq)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="font-medium text-ink">{a.applicant.fullName}</div>
                      <div>{a.case.title}</div>
                      <div className="text-ink-muted">
                        {a.case.company.name}
                        {!a.case.company.contactEmail.trim() ? <span className="ml-1 text-danger">(メール未登録)</span> : null}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <ToneBadge label={a.progressState.label} tone={progressStateTone(a)} />
                      {scheduled ? <div className="mt-1 text-xs text-ink-muted">実施予定日 {formatYmd(scheduled)}</div> : null}
                      {a.unansweredDays !== null && a.unansweredDays > 0 ? (
                        <div className="mt-1 text-xs text-warning">未回答 {a.unansweredDays}日</div>
                      ) : null}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3 text-xs">
                      <div>通知 {a.checkCount}回</div>
                      {a.checksStoppedAt ? (
                        <div className="text-warning">{a.checksStoppedReason === "LONG_UNANSWERED" ? "停止(長期未確定)" : "停止中"}</div>
                      ) : a.nextCheckAt ? (
                        <div className="text-ink-muted">次回 {formatDateTime(a.nextCheckAt)}</div>
                      ) : null}
                    </td>
                    <td className="px-4 py-3">
                      {a.referrerReportedAt ? (
                        <>
                          <div>{formatDateTime(a.referrerReportedAt)}</div>
                          {a.referrerOutcomeDate ? (
                            <div className="text-xs text-ink-muted">申告の成果発生日 {formatYmd(a.referrerOutcomeDate)}</div>
                          ) : null}
                        </>
                      ) : (
                        <span className="text-ink-muted">未報告</span>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      {a.outcomeStatus === "DEEMED_APPROVED" ? (
                        <span className="text-ink-muted">回答なし</span>
                      ) : a.advertiserRespondedAt ? (
                        <>
                          <div>
                            {a.outcomeStatus === "REJECTED" ? "否認" : "承認"} {formatDateTime(a.advertiserRespondedAt)}
                          </div>
                          <div className="text-xs text-ink-muted">
                            {a.advertiserResponseVia === "page" ? "成果確認ページ" : a.advertiserResponseVia === "admin" ? "運営が記録" : ""}
                          </div>
                        </>
                      ) : (
                        <>
                          <span className="text-ink-muted">未回答</span>
                          {a.advertiserNotifiedAt ? (
                            <div className="text-xs text-ink-muted">通知 {formatDateTime(a.advertiserNotifiedAt)}</div>
                          ) : null}
                        </>
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      {a.outcomeDate ? (
                        <>
                          {formatYmd(a.outcomeDate)}
                          {a.dateMismatch ? <div className="text-xs text-warning">申告と相違</div> : null}
                        </>
                      ) : a.rewardStatus === "CONFIRMED" ? (
                        <span className="text-danger">未設定</span>
                      ) : (
                        "-"
                      )}
                    </td>
                    <td className="whitespace-nowrap px-4 py-3">
                      {a.outcomeStatus === "AWAITING_ADVERTISER" ? (
                        deadline ? (
                          <span className={deadlinePassed ? "font-medium text-danger" : ""}>{formatYmd(deadline)}</span>
                        ) : (
                          <span className="text-warning">未設定</span>
                        )
                      ) : (
                        "-"
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <OutcomeStatusBadge status={a.outcomeStatus} />
                      {a.rewardStatus === "CONFIRMED" && a.rewardAmount === null ? (
                        <div className="mt-1">
                          <ToneBadge label="報酬金額未確定" tone="warning" />
                        </div>
                      ) : null}
                      {a.paymentHoldReason ? (
                        <div className="mt-1">
                          <ToneBadge label="支払留保" tone="danger" />
                        </div>
                      ) : null}
                      {/* 成果の報告前に運営が対象外にした申込 */}
                      {a.progressStatus === "INELIGIBLE" && a.outcomeStatus !== "REJECTED" && a.outcomeStatus !== "VOIDED" ? (
                        <div className="mt-1">
                          <ToneBadge label="対象外" tone="neutral" />
                        </div>
                      ) : null}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}

      {selected ? (
        <ApplicationDrawer application={selected} onClose={() => setSelected(null)} onUpdated={handleUpdated} />
      ) : null}
    </div>
  );
}
