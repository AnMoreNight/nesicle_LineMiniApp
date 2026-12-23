import type { BaseTaxMode, RewardType } from "./enums";

/**
 * 割合報酬の計算。算定対象の金額 × 率。成果報酬は税込とし、1円未満は切り上げる。
 * 切り捨ては、フリーランス法 第5条第1項第2号で禁止される報酬の減額にあたるため(顧問弁護士の確認による)。
 * 率は 0.01% 単位の整数(10% = 1000)。割り切れる場合は整数の割り算なので、余分に切り上がることはない。
 */
export function percentageReward(baseAmount: number, rateBp: number): number {
  return Math.ceil((baseAmount * rateBp) / 10000);
}

/** 1000 → "10"、250 → "2.5"、1025 → "10.25" */
export function formatRateBp(rateBp: number): string {
  const whole = Math.floor(rateBp / 100);
  const frac = rateBp % 100;
  if (frac === 0) return String(whole);
  return `${whole}.${String(frac).padStart(2, "0").replace(/0$/, "")}`;
}

/** "10" → 1000、"2.5" → 250。小数第2位まで。正しくなければ null */
export function parseRatePercent(value: string): number | null {
  const m = value.trim().match(/^(\d{1,3})(?:\.(\d{1,2}))?$/);
  if (!m) return null;
  const bp = Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0") || 0);
  return bp > 0 && bp <= 10000 ? bp : null;
}

/**
 * 報酬の額の説明(取引条件⑦・案件の表示)。
 * 固定: "15,000円(税込)"。割合: "仲介手数料(税別)の10%(1円未満切り上げ、税込)"
 */
export function describeReward(c: {
  rewardType?: RewardType;
  rewardAmount: number;
  rewardRateBp?: number | null;
  rewardBaseLabel?: string;
  rewardBaseTaxMode?: BaseTaxMode | null;
}): string {
  if (c.rewardType === "PERCENTAGE" && c.rewardRateBp) {
    const base = c.rewardBaseLabel?.trim() || "算定対象の金額";
    const tax = c.rewardBaseTaxMode === "TAX_INCLUDED" ? "（税込）" : c.rewardBaseTaxMode === "TAX_EXCLUDED" ? "（税別）" : "";
    return `${base}${tax}の${formatRateBp(c.rewardRateBp)}%（1円未満切り上げ、税込）`;
  }
  return `${c.rewardAmount.toLocaleString("ja-JP")}円（税込）`;
}
