import type { ApplicationListItem } from "@/types/admin";

/** 進捗の状況(API の progressStateLabel のコード)のバッジの色。成果確認の一覧と申込の詳細で共通 */
export function progressStateTone(
  a: Pick<ApplicationListItem, "progressState" | "checksStoppedReason" | "checksStoppedAt">,
): "info" | "warning" | "success" | "danger" | "neutral" {
  const code = a.progressState.code;
  if (code === "NEEDS_REVIEW" || code === "DUPLICATE_CANDIDATE") return "danger";
  if (code === "CONFIRMED") return "success";
  if (code === "REJECTED" || code === "VOIDED" || code === "INELIGIBLE" || code === "DUPLICATE") return "neutral";
  if (a.checksStoppedReason === "LONG_UNANSWERED" && a.checksStoppedAt) return "warning";
  if (["UNANSWERED", "AMOUNT_PENDING", "PARTNER_CANCELLED", "AWAITING_ADVERTISER"].includes(code)) return "warning";
  return "info";
}
