import {
  CaseStatus,
  ProgressStatus,
  RewardStatus,
  BankAccountType,
  PayoutRequestStatus,
  PayoutMethod,
  OutcomeStatus,
  ProgressAnswer,
  RewardType,
  BaseTaxMode,
  DuplicateStatus,
  AdjustmentType,
  AdjustmentStatus,
} from "./enums";

export const CASE_STATUS_LABEL_JA: Record<CaseStatus, string> = {
  DRAFT: "下書き",
  PUBLISHED: "公開中",
  SUSPENDED: "停止中",
};

export const PROGRESS_STATUS_LABEL_JA: Record<ProgressStatus, string> = {
  APPLIED: "申込",
  INTERVIEWING: "面談中",
  CONTRACTED: "契約成立",
  INELIGIBLE: "対象外",
};

export const REWARD_STATUS_LABEL_JA: Record<RewardStatus, string> = {
  UNCONFIRMED: "未確定",
  CONFIRMED: "確定(未払い)",
  PAID: "支払済み",
};

export const BANK_ACCOUNT_TYPE_LABEL_JA: Record<BankAccountType, string> = {
  ORDINARY: "普通",
  CHECKING: "当座",
};

export const PAYOUT_REQUEST_STATUS_LABEL_JA: Record<PayoutRequestStatus, string> = {
  PENDING: "申請中",
  PAID: "支払済み",
};

export const PAYOUT_METHOD_LABEL_JA: Record<PayoutMethod, string> = {
  BANK_TRANSFER: "銀行振込",
  DIGITAL_GIFT: "デジタルギフト",
};

export const OUTCOME_STATUS_LABEL_JA: Record<OutcomeStatus, string> = {
  NOT_REPORTED: "未報告",
  AWAITING_ADVERTISER: "広告主の確認待ち",
  APPROVED: "広告主が承認",
  DEEMED_APPROVED: "みなし承認",
  REJECTED: "否認・成果未達",
  VOIDED: "取消",
};

/** 進捗の回答の選択肢 */
export const PROGRESS_ANSWER_LABEL_JA: Record<ProgressAnswer, string> = {
  OUTCOME_OCCURRED: "成果発生済み",
  SCHEDULED: "実施予定日確定",
  IN_PROGRESS: "日程調整中・進行中",
  CANCELLED: "キャンセル・成果条件未達",
  UNKNOWN: "現在の状況が分からない",
};

export const REWARD_TYPE_LABEL_JA: Record<RewardType, string> = {
  FIXED: "固定金額",
  PERCENTAGE: "割合",
};

export const BASE_TAX_MODE_LABEL_JA: Record<BaseTaxMode, string> = {
  TAX_INCLUDED: "税込",
  TAX_EXCLUDED: "税別",
};

export const DUPLICATE_STATUS_LABEL_JA: Record<DuplicateStatus, string> = {
  CANDIDATE: "重複候補",
  CONFIRMED: "重複(対象外)",
  DISMISSED: "重複ではない",
};

export const ADJUSTMENT_TYPE_LABEL_JA: Record<AdjustmentType, string> = {
  ADDITIONAL: "追加報酬",
  CLAWBACK: "返還",
};

export const ADJUSTMENT_STATUS_LABEL_JA: Record<AdjustmentStatus, string> = {
  OPEN: "未精算",
  SETTLED: "精算済み",
  CANCELLED: "取り消し",
};

/** 割合報酬の算定対象の候補(案件の登録画面で選べる。自由入力も可) */
export const REWARD_BASE_SUGGESTIONS = ["売上金額", "契約金額", "買取金額", "仲介手数料"] as const;
