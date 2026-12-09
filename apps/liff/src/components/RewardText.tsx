import clsx from "clsx";
import { formatRateBp, type CaseSummaryDto } from "@nesicle/shared";
import { MoneyText } from "./MoneyText";

type RewardFields = Pick<
  CaseSummaryDto,
  "rewardType" | "rewardAmount" | "rewardLabel" | "rewardRateBp" | "rewardBaseLabel" | "rewardBaseTaxMode"
>;

/** 割合報酬の算定対象の表示(「仲介手数料（税別）」) */
export function rewardBaseText(item: RewardFields): string {
  const tax = item.rewardBaseTaxMode === "TAX_INCLUDED" ? "（税込）" : item.rewardBaseTaxMode === "TAX_EXCLUDED" ? "（税別）" : "";
  return `${item.rewardBaseLabel?.trim() || "算定対象の金額"}${tax}`;
}

/**
 * 紹介報酬の表示。固定金額は「15,000円 (ラベル)」、割合報酬は「仲介手数料（税別）の10%」。
 * (割合報酬の案件は報酬額が 0 円で登録されるため、金額では表示しない)
 */
export function RewardText({ item, className }: { item: RewardFields; className?: string }) {
  if (item.rewardType === "PERCENTAGE" && item.rewardRateBp) {
    return (
      <span>
        <span className="text-sm font-bold text-money">{rewardBaseText(item)}の</span>
        <span className={clsx("font-extrabold tabular-nums text-money", className)}>{formatRateBp(item.rewardRateBp)}%</span>
      </span>
    );
  }
  return (
    <span>
      <MoneyText amount={item.rewardAmount} className={className} />
      {item.rewardLabel ? <span className="ml-1 text-sm font-bold text-money">({item.rewardLabel})</span> : null}
    </span>
  );
}
