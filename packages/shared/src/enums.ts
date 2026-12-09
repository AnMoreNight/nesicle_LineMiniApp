export const CaseStatus = {
  DRAFT: "DRAFT",
  PUBLISHED: "PUBLISHED",
  SUSPENDED: "SUSPENDED",
} as const;
export type CaseStatus = (typeof CaseStatus)[keyof typeof CaseStatus];

/** 紹介 → 申込 → 面談 → 契約 (紹介 itself is implicit: it's the ReferralLink existing before any Application row is created) */
export const ProgressStatus = {
  APPLIED: "APPLIED",
  INTERVIEWING: "INTERVIEWING",
  CONTRACTED: "CONTRACTED",
  INELIGIBLE: "INELIGIBLE",
} as const;
export type ProgressStatus = (typeof ProgressStatus)[keyof typeof ProgressStatus];

export const RewardStatus = {
  UNCONFIRMED: "UNCONFIRMED",
  CONFIRMED: "CONFIRMED",
  PAID: "PAID",
} as const;
export type RewardStatus = (typeof RewardStatus)[keyof typeof RewardStatus];

export const ConsentSubjectType = {
  REFERRER: "REFERRER",
  APPLICANT: "APPLICANT",
} as const;
export type ConsentSubjectType = (typeof ConsentSubjectType)[keyof typeof ConsentSubjectType];

export const ConsentDocumentType = {
  TERMS: "TERMS",
  PRIVACY: "PRIVACY",
} as const;
export type ConsentDocumentType = (typeof ConsentDocumentType)[keyof typeof ConsentDocumentType];

export const BankAccountType = {
  ORDINARY: "ORDINARY",
  CHECKING: "CHECKING",
} as const;
export type BankAccountType = (typeof BankAccountType)[keyof typeof BankAccountType];

/** 報酬の支払記録の状態(PENDING は旧方式の振込申請で、まだ支払っていないもの) */
export const PayoutRequestStatus = {
  PENDING: "PENDING",
  PAID: "PAID",
} as const;
export type PayoutRequestStatus = (typeof PayoutRequestStatus)[keyof typeof PayoutRequestStatus];

/** 報酬の受取方法(パートナーがあらかじめ登録する) */
export const PayoutMethod = {
  BANK_TRANSFER: "BANK_TRANSFER",
  DIGITAL_GIFT: "DIGITAL_GIFT",
} as const;
export type PayoutMethod = (typeof PayoutMethod)[keyof typeof PayoutMethod];

/** 成果の確認状況(広告主向け利用規約 第7条第2項)。広告主の承認、またはみなし承認で成果が確定する。 */
export const OutcomeStatus = {
  NOT_REPORTED: "NOT_REPORTED",
  AWAITING_ADVERTISER: "AWAITING_ADVERTISER",
  APPROVED: "APPROVED",
  DEEMED_APPROVED: "DEEMED_APPROVED",
  REJECTED: "REJECTED",
  VOIDED: "VOIDED",
} as const;
export type OutcomeStatus = (typeof OutcomeStatus)[keyof typeof OutcomeStatus];

/** 成果発生前の進捗の回答(広告主・パートナー)。UNKNOWN はパートナーのみ。 */
export const ProgressAnswer = {
  OUTCOME_OCCURRED: "OUTCOME_OCCURRED",
  SCHEDULED: "SCHEDULED",
  IN_PROGRESS: "IN_PROGRESS",
  CANCELLED: "CANCELLED",
  UNKNOWN: "UNKNOWN",
} as const;
export type ProgressAnswer = (typeof ProgressAnswer)[keyof typeof ProgressAnswer];

/** 成果報酬の決め方 */
export const RewardType = {
  FIXED: "FIXED",
  PERCENTAGE: "PERCENTAGE",
} as const;
export type RewardType = (typeof RewardType)[keyof typeof RewardType];

/** 割合報酬の算定対象の金額が税込か税別か */
export const BaseTaxMode = {
  TAX_INCLUDED: "TAX_INCLUDED",
  TAX_EXCLUDED: "TAX_EXCLUDED",
} as const;
export type BaseTaxMode = (typeof BaseTaxMode)[keyof typeof BaseTaxMode];

/** 重複申込の判定 */
export const DuplicateStatus = {
  CANDIDATE: "CANDIDATE",
  CONFIRMED: "CONFIRMED",
  DISMISSED: "DISMISSED",
} as const;
export type DuplicateStatus = (typeof DuplicateStatus)[keyof typeof DuplicateStatus];

/** 報酬の追加(追加報酬)・返還 */
export const AdjustmentType = {
  ADDITIONAL: "ADDITIONAL",
  CLAWBACK: "CLAWBACK",
} as const;
export type AdjustmentType = (typeof AdjustmentType)[keyof typeof AdjustmentType];

export const AdjustmentStatus = {
  OPEN: "OPEN",
  SETTLED: "SETTLED",
  CANCELLED: "CANCELLED",
} as const;
export type AdjustmentStatus = (typeof AdjustmentStatus)[keyof typeof AdjustmentStatus];
