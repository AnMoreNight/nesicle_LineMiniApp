"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { BankAccountDto, PayoutMethod, PayoutMethodDto, PayoutMethodPayload } from "@nesicle/shared";
import { BankAccountType, BANK_ACCOUNT_TYPE_LABEL_JA } from "@nesicle/shared";
import { PageHeader } from "@/components/PageHeader";
import { useApiGet } from "@/lib/useApiGet";
import { api, ApiError } from "@/lib/api";
import { btnPrimary, inputBase, label as labelClass } from "@/lib/ui";
import clsx from "clsx";

const EMPTY_BANK: BankAccountDto = {
  bankName: "",
  branchName: "",
  accountType: BankAccountType.ORDINARY,
  accountNumber: "",
  accountHolder: "",
};

const METHODS: { value: PayoutMethod; title: string; description: string }[] = [
  { value: "BANK_TRANSFER", title: "銀行振込", description: "ご指定の口座にお振り込みします(振込手数料は委託者及び株式会社OPTASが負担します)。" },
  { value: "DIGITAL_GIFT", title: "デジタルギフト", description: "報酬額に相当するデジタルギフト(ギフトコード等)をメールでお送りします。" },
];

// 報酬の受取方法(銀行振込またはデジタルギフト)の登録。報酬は毎月、ここで登録した方法でお支払いする。
export default function PayoutMethodPage() {
  const router = useRouter();
  const { data, loading } = useApiGet<PayoutMethodDto>("/api/me/payout-method");
  const [method, setMethod] = useState<PayoutMethod>("BANK_TRANSFER");
  const [bank, setBank] = useState<BankAccountDto>(EMPTY_BANK);
  const [giftEmail, setGiftEmail] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // 初期リリースは銀行振込のみ(デジタルギフトは提携先が決まってから表示する)
  const available = data?.availableMethods ?? ["BANK_TRANSFER", "DIGITAL_GIFT"];
  const methods = METHODS.filter((m) => available.includes(m.value));

  useEffect(() => {
    if (!data) return;
    const avail = data.availableMethods ?? ["BANK_TRANSFER", "DIGITAL_GIFT"];
    if (data.method && avail.includes(data.method)) setMethod(data.method);
    else setMethod("BANK_TRANSFER");
    if (data.bankAccount) setBank(data.bankAccount);
    setGiftEmail(data.giftEmail || data.profileEmail);
  }, [data]);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    const payload: PayoutMethodPayload =
      method === "BANK_TRANSFER" ? { method, bankAccount: bank } : { method, giftEmail: giftEmail.trim() };
    try {
      await api.put("/api/me/payout-method", payload);
      router.push("/mypage");
    } catch (err) {
      setError(err instanceof ApiError ? err.message : "保存に失敗しました。");
    } finally {
      setSaving(false);
    }
  }

  if (loading) return null;

  return (
    <div>
      <PageHeader title="報酬の受取方法" />
      <form onSubmit={handleSubmit} className="space-y-4 px-5 py-5">
        <p className="rounded-md bg-info-soft px-3 py-2.5 text-sm leading-relaxed text-info">
          報酬は、成果発生日の月末で締め、翌月末日(金融機関の休業日の場合は前営業日)に、ここで登録した方法でお支払いします(広告主からの入金確認後)。登録内容は運営事務局のみが確認できます。
        </p>

        <div className={clsx("space-y-2", methods.length === 1 && "hidden")} role="radiogroup" aria-label="受取方法">
          {methods.map((m) => (
            <label
              key={m.value}
              className={clsx(
                "flex cursor-pointer items-start gap-3 rounded-md border bg-surface px-3.5 py-3",
                method === m.value ? "border-primary ring-2 ring-primary/30" : "border-border",
              )}
            >
              <input
                type="radio"
                name="payout-method"
                value={m.value}
                checked={method === m.value}
                onChange={() => setMethod(m.value)}
                className="mt-1 h-4 w-4 accent-[var(--color-primary)]"
              />
              <span>
                <span className="block text-base font-bold">{m.title}</span>
                <span className="mt-0.5 block text-xs text-ink-muted">{m.description}</span>
              </span>
            </label>
          ))}
        </div>

        {method === "BANK_TRANSFER" ? (
          <>
            <div>
              <label className={labelClass}>金融機関名</label>
              <input
                required
                className={inputBase}
                value={bank.bankName}
                onChange={(e) => setBank({ ...bank, bankName: e.target.value })}
                placeholder="例: みずほ銀行"
              />
            </div>
            <div>
              <label className={labelClass}>支店名</label>
              <input
                required
                className={inputBase}
                value={bank.branchName}
                onChange={(e) => setBank({ ...bank, branchName: e.target.value })}
                placeholder="例: 渋谷支店"
              />
            </div>
            <div>
              <label className={labelClass}>口座種別</label>
              <select
                className={inputBase}
                value={bank.accountType}
                onChange={(e) => setBank({ ...bank, accountType: e.target.value as BankAccountDto["accountType"] })}
              >
                {Object.values(BankAccountType).map((type) => (
                  <option key={type} value={type}>
                    {BANK_ACCOUNT_TYPE_LABEL_JA[type]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelClass}>口座番号</label>
              <input
                required
                inputMode="numeric"
                className={inputBase}
                value={bank.accountNumber}
                onChange={(e) => setBank({ ...bank, accountNumber: e.target.value })}
                placeholder="1234567"
              />
            </div>
            <div>
              <label className={labelClass}>口座名義(カナ)</label>
              <input
                required
                className={inputBase}
                value={bank.accountHolder}
                onChange={(e) => setBank({ ...bank, accountHolder: e.target.value })}
                placeholder="ヤマダ タロウ"
              />
            </div>
          </>
        ) : (
          <div>
            <label className={labelClass}>デジタルギフトを受け取るメールアドレス</label>
            <input
              required
              type="email"
              inputMode="email"
              className={inputBase}
              value={giftEmail}
              onChange={(e) => setGiftEmail(e.target.value)}
              placeholder="example@example.com"
            />
            <p className="mt-1 text-xs text-ink-muted">お支払いのたびに、このメールアドレスにデジタルギフトをお送りします。</p>
          </div>
        )}

        {error && <p className="text-sm font-bold text-danger">{error}</p>}
        <button type="submit" disabled={saving} className={clsx(btnPrimary, "w-full")}>
          {saving ? "保存中…" : "保存する"}
        </button>
      </form>
    </div>
  );
}
