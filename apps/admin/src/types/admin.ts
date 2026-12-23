import type {
  BankAccountType,
  CaseStatus,
  ProgressStatus,
  RewardStatus,
  PayoutRequestStatus,
  PayoutMethod,
  OutcomeStatus,
  ProgressAnswer,
  RewardType,
  BaseTaxMode,
  DuplicateStatus,
  AdjustmentType,
  AdjustmentStatus,
} from "@nesicle/shared";

/**
 * These types mirror exactly what apps/api/src/routes/admin/*.ts return (Prisma objects with
 * the includes shown in each handler, JSON-serialized so Date -> ISO string). There is no
 * OpenAPI spec; the route files are the contract.
 */

export interface CompanyBase {
  id: string;
  name: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface CompanyListItem extends CompanyBase {
  caseCount: number;
}

export interface CaseBase {
  id: string;
  companyId: string;
  title: string;
  category: string;
  area: string;
  summary: string;
  description: string;
  eligibilityNotes: string;
  ineligibleNotes: string;
  rewardTimingNotes: string;
  rewardLabel: string;
  rewardAmount: number;
  landingTitle: string;
  landingDescription: string;
  providerUrl: string;
  showProviderUrl: boolean;
  // 掲載終了日(ISO文字列。DATE型なので UTC 0時)。未設定なら null
  listingEndDate: string | null;
  inspectionDeadline: string;
  // 成果地点(取引条件⑦の支払期日に表示)
  outcomePoint: string;
  // 広告主の承認期限(成果発生日から何日以内)
  approvalDays: number;
  rewardType: RewardType;
  rewardRateBp: number | null;
  rewardBaseLabel: string;
  rewardBaseTaxMode: BaseTaxMode | null;
  progressCheckDays: number;
  unansweredRecheckDays: number;
  inProgressRecheckDays: number;
  unknownRecheckDays: number;
  maxRechecks: number;
  status: CaseStatus;
  createdAt: string;
  updatedAt: string;
}

export interface CaseWithCompany extends CaseBase {
  company: CompanyBase;
}

export interface CompanyDetail extends CompanyBase {
  cases: CaseBase[];
}

export interface CaseInput {
  companyId: string;
  title: string;
  category: string;
  area: string;
  summary: string;
  description: string;
  eligibilityNotes: string;
  ineligibleNotes: string;
  rewardTimingNotes: string;
  rewardLabel: string;
  rewardAmount: number;
  landingTitle: string;
  landingDescription: string;
  providerUrl: string;
  showProviderUrl: boolean;
  // YYYY-MM-DD
  listingEndDate: string;
  inspectionDeadline: string;
  outcomePoint: string;
  approvalDays: number;
  rewardType: RewardType;
  rewardRateBp: number | null;
  rewardBaseLabel: string;
  rewardBaseTaxMode: BaseTaxMode | null;
  progressCheckDays: number;
  unansweredRecheckDays: number;
  inProgressRecheckDays: number;
  unknownRecheckDays: number;
  maxRechecks: number;
}

export interface CompanyInput {
  name: string;
  contactName: string;
  contactEmail: string;
  contactPhone: string;
  notes: string;
}

export interface UserBase {
  id: string;
  lineUserId: string;
  displayName: string;
  pictureUrl: string | null;
  // 退会した日時(退会済みなら)
  withdrawnAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ReferrerProfileBase {
  id: string;
  userId: string;
  fullName: string;
  phone: string;
  email: string;
  postalCode: string;
  address: string;
  payoutMethod: PayoutMethod | null;
  giftEmail: string;
  createdAt: string;
  updatedAt: string;
}

export interface BankAccountBase {
  id: string;
  referrerProfileId: string;
  bankName: string;
  branchName: string;
  accountType: BankAccountType;
  accountNumber: string;
  accountHolder: string;
  createdAt: string;
  updatedAt: string;
}

export interface ReferralLinkBase {
  id: string;
  code: string;
  referrerId: string;
  createdAt: string;
}

export interface ApplicantBase {
  id: string;
  inquiryNumber: number;
  fullName: string;
  birthDate: string | null;
  postalCode: string;
  address: string;
  phone: string;
  email: string;
  notes: string;
  createdAt: string;
}

export interface ApplicationBase {
  id: string;
  applicantId: string;
  caseId: string;
  referralLinkId: string;
  progressStatus: ProgressStatus;
  rewardStatus: RewardStatus;
  rewardAmount: number | null;
  ineligibleReason: string | null;
  internalNotes: string;
  inquirySeq: number;
  // パートナー(紹介者)による成果報告(任意)の日時。null なら未報告。
  referrerReportedAt: string | null;
  // 以下、成果の確認(広告主向け利用規約 第7条第2項)。日付だけの項目は UTC 0時のISO文字列。
  referrerOutcomeDate: string | null;
  outcomeStatus: OutcomeStatus;
  outcomeDate: string | null;
  approvalDeadline: string | null;
  advertiserRespondedAt: string | null;
  // "page"(成果確認ページ) / "admin"(運営が記録) / ""
  advertiserResponseVia: string;
  outcomeConfirmedAt: string | null;
  advertiserNotifiedAt: string | null;
  advertiserPaidAt: string | null;
  payoutRequestId: string | null;
  // 成果発生前の進捗(両者の最新の回答)
  advertiserProgress: ProgressAnswer | null;
  advertiserProgressAt: string | null;
  advertiserScheduledDate: string | null;
  advertiserReason: string;
  partnerProgress: ProgressAnswer | null;
  partnerProgressAt: string | null;
  partnerScheduledDate: string | null;
  partnerReason: string;
  // 進捗確認の自動通知
  nextCheckAt: string | null;
  checkCount: number;
  unansweredStreak: number;
  lastCheckAt: string | null;
  checksStoppedAt: string | null;
  checksStoppedReason: string;
  // 要確認
  needsReview: boolean;
  needsReviewReason: string;
  needsReviewAt: string | null;
  // 割合報酬
  rewardBaseAmount: number | null;
  rewardRateBpApplied: number | null;
  // 支払
  paymentHoldReason: string | null;
  scheduledPaymentDate: string | null;
  paymentWaitingNotifiedAt: string | null;
  extraBillingDueDate: string | null;
  // 重複申込
  duplicateOfId: string | null;
  duplicateStatus: DuplicateStatus | null;
  createdAt: string;
  updatedAt: string;
}

export interface RewardAdjustmentItem {
  id: string;
  applicationId: string;
  type: AdjustmentType;
  amount: number;
  reason: string;
  status: AdjustmentStatus;
  createdAt: string;
  createdBy: string;
  billingDueDate: string | null;
  advertiserPaidAt: string | null;
  scheduledPaymentDate: string | null;
  offsetPending: boolean;
  payoutRequestId: string | null;
  settledAt: string | null;
  settledVia: string;
}

/** GET /api/admin/applications/:id/events */
export interface ApplicationEventItem {
  id: string;
  createdAt: string;
  actor: "PARTNER" | "ADVERTISER" | "ADMIN" | "SYSTEM";
  actorName: string;
  type: string;
  message: string;
}

/** GET /api/admin/referrers list item (flattened aggregate shape from loadReferrers()) */
export interface ReferrerListItem {
  id: string;
  displayName: string;
  fullName: string;
  phone: string;
  email: string;
  hasBankAccount: boolean;
  payoutMethod: PayoutMethod | null;
  // 退会した日時(退会済みなら)。古いAPIは返さない
  withdrawnAt?: string | null;
  linkCount: number;
  applicationCount: number;
  confirmedTotal: number;
  paidTotal: number;
  createdAt: string;
}

/** GET /api/admin/referrers/:id */
export interface ReferrerDetail extends UserBase {
  referrerProfile: (ReferrerProfileBase & { bankAccount: BankAccountBase | null }) | null;
  referralLinks: Array<
    ReferralLinkBase & {
      cases: Array<{ id: string; referralLinkId: string; caseId: string; case: CaseBase }>;
      applications: Array<ApplicationBase & { applicant: ApplicantBase; case: CaseBase }>;
    }
  >;
}

/** GET /api/admin/applicants and GET /api/admin/applicants/:id (same include shape) */
export interface ApplicantDetail extends ApplicantBase {
  applications: Array<
    ApplicationBase & {
      case: CaseBase;
      referralLink: ReferralLinkBase & { referrer: UserBase };
    }
  >;
}

/** GET /api/admin/applications, GET .../:id, PATCH .../:id (same includeForList shape) */
export interface ApplicationListItem extends ApplicationBase {
  applicant: ApplicantBase;
  case: CaseWithCompany;
  // url: どの紹介URLからの申込か(紹介者に発行した紹介URL)。古いAPIは返さないことがある。
  referralLink: ReferralLinkBase & { referrer: UserBase; url?: string };
  // 広告主向け成果確認ページのURL(確認を依頼したことがあるものだけ)
  advertiserOutcomeUrl?: string | null;
  // 以下はAPIが付け加える項目
  adjustments: RewardAdjustmentItem[];
  progressState: { code: string; label: string };
  // 未回答期間(日)。成果発生前の申込だけ
  unansweredDays: number | null;
  // パートナーの申告と広告主の成果発生日が異なる
  dateMismatch: boolean;
  // 支払予定日(未定・対象外なら null)
  paymentDate: string | null;
  duplicateOf: {
    id: string;
    inquiryNumber: string;
    applicantName: string;
    phone: string;
    email: string;
    referrerName: string;
    createdAt: string;
    progressStatus: ProgressStatus;
    outcomeStatus: OutcomeStatus;
    duplicateStatus: DuplicateStatus | null;
  } | null;
}

/** GET /api/admin/outcomes/summary: 広告主ごとの未確定の件数 */
export interface OutcomeSummaryRow {
  companyId: string;
  companyName: string;
  open: number;
  awaiting: number;
  needsReview: number;
  longPending: number;
  amountPending: number;
  duplicates: number;
}

/** POST /api/admin/applications/:id/outcome/request */
export interface OutcomeRequestResult {
  result: { sent: true } | { sent: false; reason: "NO_COMPANY_EMAIL" | "MAIL_NOT_CONFIGURED" | "SEND_FAILED" };
  application: ApplicationListItem;
}

export interface AdminStats {
  referrerCount: number;
  publishedCaseCount: number;
  applicationsThisMonth: number;
  pendingPayoutTotal: number;
  paidThisMonthTotal: number;
  // 古いAPIは返さない
  awaitingAdvertiserCount?: number;
  needsReviewCount?: number;
  longPendingCount?: number;
  duplicateCandidateCount?: number;
  amountPendingCount?: number;
}

export interface ApplicationUpdateInput {
  progressStatus?: ProgressStatus;
  rewardStatus?: RewardStatus;
  rewardAmount?: number | null;
  ineligibleReason?: string | null;
  internalNotes?: string;
}

/** GET /api/admin/payout-requests */
export interface PayoutRequestListItem {
  id: string;
  amount: number;
  method: PayoutMethod;
  status: PayoutRequestStatus;
  requestedAt: string;
  paidAt: string | null;
  // 支払予定日(UTC 0時のISO文字列)。null なら旧方式の振込申請
  scheduledDate: string | null;
  destination: string;
  user: UserBase & {
    referrerProfile: (ReferrerProfileBase & { bankAccount: BankAccountBase | null }) | null;
  };
  applications: Array<ApplicationBase & { case: CaseBase; applicant: ApplicantBase }>;
  adjustments: RewardAdjustmentItem[];
}

/** パートナーの支払の明細1行(GET /api/admin/payouts) */
export interface PayoutLine {
  kind: "REWARD" | "ADDITIONAL" | "CLAWBACK";
  id: string;
  applicationId: string;
  inquiryNumber: string;
  caseTitle: string;
  companyName: string;
  applicantName: string;
  outcomeDate: string | null;
  amount: number | null;
  reason: string;
  advertiserPaid: boolean;
  scheduledDate: string | null;
  overridden: boolean;
  blockedReason: string | null;
}

/** パートナー × 支払予定日 */
export interface PartnerPayoutGroup {
  userId: string;
  displayName: string;
  fullName: string;
  withdrawn: boolean;
  method: PayoutMethod | null;
  destination: string;
  scheduledDate: string;
  overdue: boolean;
  lines: PayoutLine[];
  receivedTotal: number;
  unreceivedTotal: number;
  offsets: PayoutLine[];
}

export interface PartnerPayoutsResponse {
  today: string;
  groups: PartnerPayoutGroup[];
  // 入金待ち・支払予定日が未定のもの(パートナーごと)
  waiting: Array<{ userId: string; displayName: string; fullName: string; lines: PayoutLine[] }>;
  // 支払の対象外(留保・要確認・重複候補・報酬金額未確定・成果発生日なし)
  blocked: PayoutLine[];
  // 未精算の返還(パートナーごと)
  clawbacks: Array<{ userId: string; displayName: string; lines: PayoutLine[] }>;
  missingOutcomeDateCount: number;
}

/** GET /api/admin/advertiser-payments */
export interface BillingLine {
  kind: "REWARD" | "ADDITIONAL";
  id: string;
  applicationId: string;
  inquiryNumber: string;
  caseTitle: string;
  applicantName: string;
  referrerName: string;
  outcomeDate: string | null;
  amount: number | null;
  reason: string;
  advertiserPaidAt: string | null;
  late: boolean;
  paid: boolean;
}

export interface AdvertiserPaymentGroup {
  key: string;
  kind: "REGULAR" | "EXTRA" | "ADDITIONAL";
  companyId: string;
  companyName: string;
  contactEmail: string;
  closingMonth: string | null;
  dueDate: string;
  closed: boolean;
  overdue: boolean;
  lines: BillingLine[];
  count: number;
  amount: number;
  pendingCount: number;
  receivedCount: number;
  receivedAmount: number;
  lastReceivedAt: string | null;
  status: "UNPAID" | "PARTIAL" | "RECEIVED";
  lateCount: number;
}

export interface AdvertiserPaymentsResponse {
  today: string;
  months: string[];
  groups: AdvertiserPaymentGroup[];
  nextDueDate: string;
}
