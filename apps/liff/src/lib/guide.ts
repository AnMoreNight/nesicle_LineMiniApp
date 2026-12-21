import type { CaseSummaryDto } from "@nesicle/shared";
import type { GuideNo } from "@/components/GuideMark";

// 紹介報酬の表示に使う記入シートの項目(固定金額: 報酬表示ラベル・報酬額 / 割合: 割合・算定対象・税込/税別)
export function rewardGuideNos(c: Pick<CaseSummaryDto, "rewardType" | "rewardRateBp">): GuideNo[] {
  return c.rewardType === "PERCENTAGE" && c.rewardRateBp ? [10, 11, 12] : [8, 9];
}
