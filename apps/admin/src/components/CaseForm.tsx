"use client";

import { useState, type FormEvent } from "react";
import {
  describeReward,
  formatRateBp,
  parseRatePercent,
  paymentDueText,
  REWARD_BASE_SUGGESTIONS,
  type BaseTaxMode,
  type RewardType,
} from "@nesicle/shared";
import { Button, Field, Input, Select, Textarea } from "@/components/ui";
import type { CaseInput, CompanyBase } from "@/types/admin";

// `category` is a free-text column in the schema (no enum) — these are just suggestions
// (from packages/db/prisma/seed.ts) offered via a <datalist>, not an enforced whitelist.
const CATEGORY_SUGGESTIONS = ["転職", "車買取", "保険", "引越し", "不動産"];

// 取引条件⑥で、検査を完了する期日が未入力の案件に表示する文面(LIFF の transactionTerms.ts と同じ)
const defaultInspectionDeadline = (days: number) => `成果発生日から${days}日経過した日`;

interface CaseFormProps {
  companies: CompanyBase[];
  // 編集時は案件のデータをそのまま渡す(掲載終了日はISO文字列か null で届く)
  initial?: Partial<Omit<CaseInput, "listingEndDate">> & { listingEndDate?: string | null };
  submitLabel: string;
  onSubmit: (input: CaseInput) => Promise<void>;
}

export function CaseForm({ companies, initial, submitLabel, onSubmit }: CaseFormProps) {
  const [values, setValues] = useState<CaseInput>({
    companyId: initial?.companyId ?? companies[0]?.id ?? "",
    title: initial?.title ?? "",
    category: initial?.category ?? "",
    area: initial?.area ?? "",
    summary: initial?.summary ?? "",
    description: initial?.description ?? "",
    eligibilityNotes: initial?.eligibilityNotes ?? "",
    ineligibleNotes: initial?.ineligibleNotes ?? "",
    rewardTimingNotes: initial?.rewardTimingNotes ?? "",
    rewardLabel: initial?.rewardLabel ?? "",
    rewardAmount: initial?.rewardAmount ?? 0,
    landingTitle: initial?.landingTitle ?? "",
    landingDescription: initial?.landingDescription ?? "",
    providerUrl: initial?.providerUrl ?? "",
    showProviderUrl: initial?.showProviderUrl ?? false,
    // DATE型は UTC 0時のISO文字列で届くので、日付部分(YYYY-MM-DD)だけを入力欄に入れる
    listingEndDate: initial?.listingEndDate ? initial.listingEndDate.slice(0, 10) : "",
    inspectionDeadline: initial?.inspectionDeadline ?? "",
    outcomePoint: initial?.outcomePoint ?? "",
    approvalDays: initial?.approvalDays ?? 3,
    rewardType: initial?.rewardType ?? "FIXED",
    rewardRateBp: initial?.rewardRateBp ?? null,
    rewardBaseLabel: initial?.rewardBaseLabel ?? "",
    rewardBaseTaxMode: initial?.rewardBaseTaxMode ?? null,
    progressCheckDays: initial?.progressCheckDays ?? 3,
    unansweredRecheckDays: initial?.unansweredRecheckDays ?? 3,
    inProgressRecheckDays: initial?.inProgressRecheckDays ?? 7,
    unknownRecheckDays: initial?.unknownRecheckDays ?? 7,
    maxRechecks: initial?.maxRechecks ?? 3,
  });
  // 割合は「10」「2.5」のように%で入力し、0.01%単位の整数(10% = 1000)で保存する
  const [rateText, setRateText] = useState(initial?.rewardRateBp ? formatRateBp(initial.rewardRateBp) : "");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  function set<K extends keyof CaseInput>(key: K, value: CaseInput[K]) {
    setValues((v) => ({ ...v, [key]: value }));
  }

  const percentage = values.rewardType === "PERCENTAGE";
  const rateBp = parseRatePercent(rateText);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    if (percentage) {
      if (!rateBp) return setError("割合は 0.01〜100 の数字で入力してください(例: 10、2.5)。");
      if (!values.rewardBaseLabel.trim()) return setError("割合報酬の算定対象を入力してください(例: 売上金額)。");
      if (!values.rewardBaseTaxMode) return setError("算定対象の金額が税込か税別かを選んでください。");
    }
    setSubmitting(true);
    try {
      await onSubmit(
        percentage
          ? { ...values, rewardRateBp: rateBp, rewardAmount: 0 }
          : { ...values, rewardRateBp: null, rewardBaseLabel: "", rewardBaseTaxMode: null },
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "保存に失敗しました。");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="掲載企業">
          <Select required value={values.companyId} onChange={(e) => set("companyId", e.target.value)}>
            <option value="" disabled>
              選択してください
            </option>
            {companies.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="カテゴリ" hint="自由入力（例: 転職 / 車買取 / 保険 / 引越し / 不動産）">
          <Input
            required
            maxLength={30}
            list="case-category-suggestions"
            value={values.category}
            onChange={(e) => set("category", e.target.value)}
          />
          <datalist id="case-category-suggestions">
            {CATEGORY_SUGGESTIONS.map((c) => (
              <option key={c} value={c} />
            ))}
          </datalist>
        </Field>
      </div>

      <Field label="案件タイトル（紹介者向け）" hint="パートナーの案件一覧に表示されます（例: 引越し予定の知人を紹介して15,000円）">
        <Input required maxLength={100} value={values.title} onChange={(e) => set("title", e.target.value)} />
      </Field>

      <Field label="エリア">
        <Input required maxLength={60} value={values.area} onChange={(e) => set("area", e.target.value)} />
      </Field>

      <Field label="概要（一覧表示用の短文）">
        <Textarea
          required
          maxLength={200}
          rows={2}
          value={values.summary}
          onChange={(e) => set("summary", e.target.value)}
        />
      </Field>

      <Field label="詳細説明（紹介者向け）">
        <Textarea
          required
          maxLength={4000}
          rows={6}
          value={values.description}
          onChange={(e) => set("description", e.target.value)}
        />
      </Field>

      <fieldset className="space-y-4 rounded-lg border border-border p-4">
        <legend className="px-1 text-sm font-semibold text-ink">成果報酬</legend>
        <div className="flex flex-wrap gap-4 text-sm text-ink">
          {(
            [
              ["FIXED", "固定金額"],
              ["PERCENTAGE", "算定対象の金額に対する割合"],
            ] as [RewardType, string][]
          ).map(([type, label]) => (
            <label key={type} className="flex items-center gap-2">
              <input type="radio" name="rewardType" checked={values.rewardType === type} onChange={() => set("rewardType", type)} />
              {label}
            </label>
          ))}
        </div>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <Field label="報酬表示ラベル" hint={percentage ? "例: 仲介手数料の10%" : "例: 最大30,000円"}>
            <Input
              required
              maxLength={60}
              value={values.rewardLabel}
              onChange={(e) => set("rewardLabel", e.target.value)}
            />
          </Field>
          {percentage ? null : (
            <Field label="報酬額（円・税込）">
              <Input
                type="number"
                required
                min={0}
                value={values.rewardAmount}
                onChange={(e) => set("rewardAmount", Number(e.target.value))}
              />
            </Field>
          )}
        </div>
        {percentage ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
            <Field label="割合（%）" hint="0.01%単位。例: 10、2.5">
              <Input
                inputMode="decimal"
                required
                maxLength={6}
                value={rateText}
                onChange={(e) => setRateText(e.target.value)}
              />
            </Field>
            <Field label="算定対象" hint="候補から選ぶか自由に入力">
              <Input
                required
                maxLength={60}
                list="case-reward-base-suggestions"
                value={values.rewardBaseLabel}
                onChange={(e) => set("rewardBaseLabel", e.target.value)}
              />
              <datalist id="case-reward-base-suggestions">
                {REWARD_BASE_SUGGESTIONS.map((b) => (
                  <option key={b} value={b} />
                ))}
              </datalist>
            </Field>
            <Field label="算定対象の金額">
              <Select
                required
                value={values.rewardBaseTaxMode ?? ""}
                onChange={(e) => set("rewardBaseTaxMode", (e.target.value || null) as BaseTaxMode | null)}
              >
                <option value="" disabled>
                  選択してください
                </option>
                <option value="TAX_INCLUDED">税込</option>
                <option value="TAX_EXCLUDED">税別</option>
              </Select>
            </Field>
          </div>
        ) : null}
        <p className="text-xs leading-relaxed text-ink-muted">
          取引条件⑦(報酬の額)の表示: 「
          {describeReward({ ...values, rewardRateBp: percentage ? rateBp : null })}」
          {percentage
            ? "。広告主が成果を承認するときに算定対象の金額を入力すると、成果報酬を自動で計算します(1円未満切り上げ、税込)。金額が未入力のままみなし承認になった場合は「報酬金額未確定」になり、広告主へ入力をお願いする通知を送ります。管理画面から代わりに入力することもできます。"
            : ""}
        </p>
      </fieldset>

      <Field label="対象条件（紹介者向け）" hint="任意">
        <Textarea rows={3} maxLength={1000} value={values.eligibilityNotes} onChange={(e) => set("eligibilityNotes", e.target.value)} />
      </Field>

      <Field label="対象外条件（紹介者向け）" hint="任意">
        <Textarea rows={3} maxLength={1000} value={values.ineligibleNotes} onChange={(e) => set("ineligibleNotes", e.target.value)} />
      </Field>

      <Field label="報酬支払時期に関する注記" hint="任意">
        <Textarea
          rows={3}
          maxLength={1000}
          value={values.rewardTimingNotes}
          onChange={(e) => set("rewardTimingNotes", e.target.value)}
        />
      </Field>

      <fieldset className="space-y-4 rounded-lg border border-border p-4">
        <legend className="px-1 text-sm font-semibold text-ink">取引条件（紹介URLの「詳細」に表示）</legend>
        <p className="text-xs leading-relaxed text-ink-muted">
          フリーランス法に基づき、パートナーに明示する取引条件です。紹介URLの「詳細」画面に表示されます。
        </p>
        <Field label="掲載終了日" hint="広告主と合意した掲載終了日。取引条件④（役務の提供を受ける期間）の終わりとして表示します">
          <Input
            type="date"
            required
            value={values.listingEndDate}
            onChange={(e) => set("listingEndDate", e.target.value)}
            className="sm:w-56"
          />
        </Field>
        <Field
          label="承認期限（日数）"
          hint="パートナーの成果報告を広告主へ通知した日から数えて、この日数を過ぎても承認・否認がない成果は自動でみなし承認になります（広告主向け利用規約 第7条第2項。原則は3日。3日を超える場合は広告主との覚書で合意したときだけにしてください）"
        >
          <Input
            type="number"
            required
            min={1}
            max={90}
            value={values.approvalDays}
            onChange={(e) => set("approvalDays", Number(e.target.value))}
            className="sm:w-32"
          />
        </Field>
        <Field
          label="検査を完了する期日"
          hint={`取引条件⑥に表示します。未入力の場合は「${defaultInspectionDeadline(values.approvalDays || 3)}」と表示します。承認期限の日数と合う文面にしてください`}
        >
          <Input
            maxLength={200}
            placeholder="例: 紹介した方が引っ越しを完了した日から3日経過した日"
            value={values.inspectionDeadline}
            onChange={(e) => set("inspectionDeadline", e.target.value)}
          />
        </Field>
        <Field
          label="成果地点"
          hint="成果発生日とする時点を「○○日」の形で入力してください（例: 商品購入の決済完了日、無料相談の申込完了日）。シート「個別取引条件」の成果地点を転記し、報酬支払時期に関する注記（取引条件③の成果）と合う内容にしてください"
        >
          <Input
            required
            maxLength={100}
            placeholder="例: 引越し作業の完了日"
            value={values.outcomePoint}
            onChange={(e) => set("outcomePoint", e.target.value)}
          />
        </Field>
        <p className="text-xs leading-relaxed text-ink-muted">取引条件⑦(支払期日)の表示: 「{paymentDueText(values.outcomePoint)}」</p>
      </fieldset>

      <fieldset className="space-y-4 rounded-lg border border-border p-4">
        <legend className="px-1 text-sm font-semibold text-ink">進捗確認の自動通知</legend>
        <p className="text-xs leading-relaxed text-ink-muted">
          広告主・パートナーのどちらからも成果の報告がない申込について、広告主へメール、パートナーへLINEで進捗を確認します(毎日10時)。実施予定日が確定した申込は、予定日の翌日に確認します。
          再通知の上限回数を超えても回答がない申込は「長期未確定」として自動通知を止めます(成果未達とは扱いません。その後も報告はできます)。
        </p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <Field label="最初の確認（申込から何日後）">
            <Input
              type="number"
              required
              min={1}
              max={60}
              value={values.progressCheckDays}
              onChange={(e) => set("progressCheckDays", Number(e.target.value))}
            />
          </Field>
          <Field label="未回答の再通知（何日後）" hint="パートナーのキャンセル報告・金額入力のお願いも同じ日数">
            <Input
              type="number"
              required
              min={1}
              max={60}
              value={values.unansweredRecheckDays}
              onChange={(e) => set("unansweredRecheckDays", Number(e.target.value))}
            />
          </Field>
          <Field label="再通知の上限回数" hint="0回なら最初の確認だけ">
            <Input
              type="number"
              required
              min={0}
              max={20}
              value={values.maxRechecks}
              onChange={(e) => set("maxRechecks", Number(e.target.value))}
            />
          </Field>
          <Field label="「日程調整中・進行中」の再確認（何日後）">
            <Input
              type="number"
              required
              min={1}
              max={90}
              value={values.inProgressRecheckDays}
              onChange={(e) => set("inProgressRecheckDays", Number(e.target.value))}
            />
          </Field>
          <Field label="「分からない」の再確認（何日後）">
            <Input
              type="number"
              required
              min={1}
              max={90}
              value={values.unknownRecheckDays}
              onChange={(e) => set("unknownRecheckDays", Number(e.target.value))}
            />
          </Field>
        </div>
      </fieldset>

      <div className="space-y-2">
        <Field label="提供会社のWebサイトURL" hint="任意。https:// から入力してください">
          <Input
            type="url"
            maxLength={500}
            placeholder="例: https://www.example.co.jp/"
            value={values.providerUrl}
            onChange={(e) => {
              const url = e.target.value;
              // URLを消したら表示もオフにする(空のリンクを出さない)
              setValues((v) => ({ ...v, providerUrl: url, showProviderUrl: url.trim() ? v.showProviderUrl : false }));
            }}
          />
        </Field>
        <label className="flex items-start gap-2 text-sm text-ink">
          <input
            type="checkbox"
            className="mt-0.5"
            checked={values.showProviderUrl}
            disabled={!values.providerUrl.trim()}
            onChange={(e) => set("showProviderUrl", e.target.checked)}
          />
          <span>
            アプリにWebサイトURLを表示する
            <span className="block text-xs text-ink-muted">
              紹介者の案件詳細と、紹介先（申込者）の画面に表示します。オフにすると、URLを登録したまま表示しません。
            </span>
          </span>
        </label>
      </div>

      <fieldset className="space-y-4 rounded-lg border border-border p-4">
        <legend className="px-1 text-sm font-semibold text-ink">紹介先（申込者）向けの表示</legend>
        <p className="text-xs leading-relaxed text-ink-muted">
          紹介URLを受け取った方が見る画面と、申込完了メールに表示されます。紹介者の報酬には触れず、サービスの内容や申し込むメリットを書いてください。
        </p>
        <Field label="サービス名" hint="未入力の場合は「掲載企業名のカテゴリサービス」と表示されます">
          <Input
            maxLength={100}
            placeholder="例: お引越しの無料お見積もり"
            value={values.landingTitle}
            onChange={(e) => set("landingTitle", e.target.value)}
          />
        </Field>
        <Field label="サービスの説明" hint="未入力の場合は汎用の案内文が表示されます">
          <Textarea
            rows={5}
            maxLength={4000}
            placeholder="例: 関西エリアのお引越しに対応。お見積もりは無料で、ご希望の日程に合わせてご提案します。"
            value={values.landingDescription}
            onChange={(e) => set("landingDescription", e.target.value)}
          />
        </Field>
      </fieldset>

      {error ? <p className="text-sm text-danger">{error}</p> : null}

      <Button type="submit" disabled={submitting}>
        {submitting ? "保存中..." : submitLabel}
      </Button>
    </form>
  );
}
