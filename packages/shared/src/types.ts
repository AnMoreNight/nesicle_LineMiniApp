import type {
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
  AdjustmentStatus,
} from "./enums";

export interface CaseSummaryDto {
  id: string;
  title: string;
  category: string;
  area: string;
  summary: string;
  rewardLabel: string;
  rewardAmount: number;
  status: CaseStatus;
  companyName: string;
  // 報酬の決め方(固定金額 / 割合)。古いAPIは返さないため任意
  rewardType?: RewardType;
  // 割合報酬: 率(0.01%単位。10% = 1000)・算定対象・算定対象の金額の税込/税別。固定金額なら率は null
  rewardRateBp?: number | null;
  rewardBaseLabel?: string;
  rewardBaseTaxMode?: BaseTaxMode | null;
}

export interface CaseDetailDto extends CaseSummaryDto {
  description: string;
  eligibilityNotes: string;
  ineligibleNotes: string;
  rewardTimingNotes: string;
  // 提供会社のWebサイト。管理画面で「表示する」にした案件だけ入る。
  providerUrl: string | null;
}

// 紹介URLに含まれる案件。紹介メッセージ(紹介先向けのサービス名)と、取引条件の表示に使う項目を含む。
export interface ReferralLinkCaseDto extends CaseSummaryDto {
  recipientTitle: string;
  eligibilityNotes: string;
  ineligibleNotes: string;
  rewardTimingNotes: string;
  // 掲載終了日 (YYYY-MM-DD)。取引条件④の期間の終わり。未設定なら null。
  listingEndDate: string | null;
  // 検査を完了する期日(取引条件⑥)。空なら標準の文面(成果発生日から approvalDays 日経過した日)を表示する。
  inspectionDeadline: string;
  // 以下は古いAPIは返さないため任意
  // 広告主の承認期限(日数)
  approvalDays?: number;
  // 成果地点(成果発生日とする時点。例: 商品購入の決済完了日)。取引条件⑦の支払期日に表示する。空なら③の成果の条件を指す文面。
  outcomePoint?: string;
}

export interface ReferralLinkDto {
  id: string;
  code: string;
  url: string;
  createdAt: string;
  cases: ReferralLinkCaseDto[];
  // 取引条件に記載する紹介者(受託者)の名称。プロフィールの氏名、未登録ならLINEの表示名。
  referrerName: string;
  // デジタルギフトでの支払に対応しているか(取引条件⑧の記載が変わる)。古いAPIは返さないため任意
  digitalGiftEnabled?: boolean;
}

export interface ReferrerApplicationDto {
  id: string;
  applicantName: string;
  caseTitle: string;
  progressStatus: ProgressStatus;
  rewardStatus: RewardStatus;
  rewardAmount: number | null;
  referredAt: string;
  updatedAt: string;
  ineligibleReason: string | null;
  // パートナー自身による成果報告(任意)の日時。null なら未報告。
  referrerReportedAt: string | null;
  // 以下は古いAPIは返さないため任意
  // パートナーが成果報告で申告した成果発生日 (YYYY-MM-DD)
  referrerOutcomeDate?: string | null;
  outcomeStatus?: OutcomeStatus;
  // 成果発生日 (YYYY-MM-DD)。成果が確定すると入る
  outcomeDate?: string | null;
  // 広告主の承認期限 (YYYY-MM-DD)。この日が終わるまでに回答がなければみなし承認
  approvalDeadline?: string | null;
  // 確定済み・未払いの報酬の支払予定日 (YYYY-MM-DD)。未定なら null
  scheduledPaymentDate?: string | null;
  // 広告主からの入金待ち(支払予定日は未定)
  paymentWaiting?: boolean;
  // 進捗の回答(パートナー自身・広告主の最新の回答)
  partnerProgress?: ProgressAnswer | null;
  partnerProgressAt?: string | null;
  partnerScheduledDate?: string | null;
  partnerReason?: string;
  advertiserProgress?: ProgressAnswer | null;
  advertiserScheduledDate?: string | null;
  // 進捗確認への回答をお願いしている(アプリを開いたときに表示する)
  needsPartnerAnswer?: boolean;
  // 今パートナーが回答できる選択肢
  allowedAnswers?: ProgressAnswer[];
  // 報告が食い違う等で、運営が確認中
  underReview?: boolean;
  rewardType?: RewardType;
  // 割合報酬で、成果は確定したが報酬額が未確定(広告主からの金額の報告待ち)
  rewardAmountPending?: boolean;
  // 後から確定した追加報酬
  additionalRewards?: Array<{ amount: number; reason: string; paid: boolean }>;
}

// 進捗の回答(パートナー・広告主)。成果発生済み・実施予定日確定は日付、キャンセルは理由が必要。
// baseAmount は割合報酬の案件で、広告主が成果発生を報告するときの算定対象の金額。
export interface ProgressAnswerPayload {
  answer: ProgressAnswer;
  date?: string;
  reason?: string;
  baseAmount?: number;
}

// パートナーの成果報告。成果発生日を省くと報告した日。
export interface ReportOutcomePayload {
  outcomeDate?: string;
}

// 支払予定日ごとにまとめた、確定済み・未払いの報酬(同じ日の支払は合算する)
export interface ScheduledPaymentDto {
  scheduledDate: string;
  amount: number;
  count: number;
  // 対象の成果発生月 ("YYYY-MM")
  closingMonths: string[];
}

export interface RewardsSummaryDto {
  unconfirmedTotal: number;
  confirmedTotal: number;
  paidTotal: number;
  lifetimeTotal: number;
  hasBankAccount: boolean;
  // 以下は古いAPIは返さないため任意
  // 登録済みの報酬の受取方法。null なら未登録
  payoutMethod?: PayoutMethod | null;
  scheduledPayments?: ScheduledPaymentDto[];
  // 確定済みだが成果発生日が未設定で、支払予定日をまだ決められない報酬(運営が確認中)
  unscheduledTotal?: number;
  // 広告主からの入金待ちで、支払予定日が未定の報酬
  waitingTotal?: number;
  waitingCount?: number;
  // 割合報酬で、報酬額が未確定の成果の件数
  amountPendingCount?: number;
  // 返還をお願いしている報酬
  clawbacks?: Array<{ amount: number; reason: string; status: AdjustmentStatus }>;
}

export interface PayoutRequestApplicationSummary {
  caseTitle: string;
  rewardAmount: number | null;
}

// 報酬の支払記録(毎月の支払。旧方式の振込申請を含む)
export interface PayoutRequestDto {
  id: string;
  amount: number;
  method: PayoutMethod;
  status: PayoutRequestStatus;
  requestedAt: string;
  paidAt: string | null;
  // 支払予定日 (YYYY-MM-DD)。null なら旧方式の振込申請
  scheduledDate?: string | null;
  // 対象の成果発生月 ("YYYY-MM")
  months?: string[];
  applications: PayoutRequestApplicationSummary[];
}

// 報酬の受取方法(マイページで登録)
export interface PayoutMethodDto {
  method: PayoutMethod | null;
  bankAccount: BankAccountDto | null;
  giftEmail: string;
  // プロフィールのメールアドレス(デジタルギフトの送付先の初期値)
  profileEmail: string;
  // 今選べる受取方法(初期リリースは銀行振込のみ)。古いAPIは返さないため任意
  availableMethods?: PayoutMethod[];
}

export type PayoutMethodPayload =
  | { method: "BANK_TRANSFER"; bankAccount: BankAccountDto }
  | { method: "DIGITAL_GIFT"; giftEmail: string };

// 退会できるか(未確定の成果・未払いの報酬・未返還の報酬がある間は退会できない)
export interface WithdrawalStatusDto {
  canWithdraw: boolean;
  blockers: Array<{ kind: "UNCONFIRMED_OUTCOMES" | "UNPAID_REWARDS" | "OPEN_CLAWBACKS"; count: number }>;
}

// 広告主向けの成果確認ページ(メールのリンクから開く。ログインなし)
export interface AdvertiserOutcomeDto {
  inquiryNumber: string;
  caseTitle: string;
  companyName: string;
  applicantName: string;
  appliedOn: string;
  outcomeStatus: OutcomeStatus;
  // 対象外になった申込(回答は受け付けない)
  ineligible: boolean;
  approvalDays: number;
  referrerReportedAt: string | null;
  referrerOutcomeDate: string | null;
  approvalDeadline: string | null;
  outcomeDate: string | null;
  respondedAt: string | null;
  rejectReason: string | null;
  // 回答できる成果発生日の範囲 (YYYY-MM-DD)
  minOutcomeDate: string;
  maxOutcomeDate: string;
  // 以下は古いAPIは返さないため任意
  // 広告主の最新の進捗の回答
  advertiserProgress?: ProgressAnswer | null;
  advertiserScheduledDate?: string | null;
  advertiserReason?: string;
  // パートナーからキャンセルの報告があり、広告主の確認を待っている
  partnerCancelled?: boolean;
  partnerReason?: string;
  // 今回答できる選択肢
  allowedAnswers?: ProgressAnswer[];
  // 報告が食い違う等で、運営が確認中
  underReview?: boolean;
  // 割合報酬
  rewardType?: RewardType;
  rewardRateBp?: number | null;
  rewardBaseLabel?: string;
  rewardBaseTaxMode?: BaseTaxMode | null;
  rewardBaseAmount?: number | null;
  rewardAmount?: number | null;
  // 成果は確定したが、算定対象の金額の入力を待っている
  amountPending?: boolean;
}

export interface ReferrerProfileDto {
  displayName: string;
  fullName: string;
  phone: string;
  email: string;
  postalCode: string;
  address: string;
}

export interface BankAccountDto {
  bankName: string;
  branchName: string;
  accountType: BankAccountType;
  accountNumber: string;
  accountHolder: string;
}

// 紹介された方(申込者)向けの案件情報。title/description は申込者向けの文面(landingTitle /
// landingDescription、未入力なら汎用文面)。紹介者向けの文面・報酬・報酬条件は含めない。
export interface ReferralLandingCaseDto {
  id: string;
  title: string;
  category: string;
  area: string;
  companyName: string;
  description: string;
  // 提供会社のWebサイト。管理画面で「表示する」にした案件だけ入る。
  providerUrl: string | null;
}

export interface ReferralLandingDto {
  referrerDisplayName: string;
  cases: ReferralLandingCaseDto[];
}

// 案件のプレビュー(公開前に、広告主に掲載内容を確認していただくページ。ログイン不要)。
// パートナー・申込者に表示する内容を、実際の画面と同じ変換(serialize.ts)で返す。
export interface CasePreviewDto {
  status: CaseStatus;
  // 掲載終了日を過ぎているか(公開中でも、紹介・申込の受付は止まっている)
  listingEnded: boolean;
  // このプレビューURLの有効期限
  expiresAt: string;
  // パートナーの案件カード・案件詳細
  detail: CaseDetailDto;
  // 紹介URLの「詳細」(取引条件)
  linkCase: ReferralLinkCaseDto;
  // 紹介URLを開いた方(申込者)の画面
  landing: ReferralLandingCaseDto;
  // 取引条件⑧の記載(デジタルギフトに対応しているか)
  digitalGiftEnabled: boolean;
}

// 管理画面で発行するプレビューURL
export interface CasePreviewLinkDto {
  url: string;
  expiresAt: string;
  // 記入シートの各項目の表示箇所(画面イメージ)のページ
  guideUrl: string;
}

export interface ApplyResultDto {
  // 今回新しく受け付けた申込の件数(すでに対応中だった案件は含まない)
  applicationCount: number;
  confirmationEmailSent: boolean;
  // 案件ごとに固有のお問い合わせ番号 (例: "OP-000123-1", "OP-000123-2")。
  // alreadyApplied: 同じ方が同じ案件にすでに申し込み済み(対応中)のため、新しい申込は作らず既存の番号を返したもの。
  applications: Array<{ inquiryNumber: string; caseTitle: string; companyName: string; alreadyApplied?: boolean }>;
}

// この端末で以前に申し込んだ方の連絡先。申込フォームにあらかじめ入力するために使う。
export interface ReturningApplicantDto {
  fullName: string;
  postalCode: string;
  address: string;
  phone: string;
  email: string;
  // 現在の利用規約・プライバシーポリシーに、以前のお申し込みで同意済みか(同意済みなら再度のチェックは不要)
  agreedTerms: boolean;
  // すでに申し込み済み(対応中・成約済み)の案件。紹介ページ・申込フォームで「お申し込み済み」と表示し、選べなくする。
  appliedCaseIds: string[];
}

// 申込者の登録(初回のみ)。連絡先と、利用規約・プライバシーポリシーへの同意。
// 登録するとこの端末に目印のCookieが付き、以降は紹介ページから直接申し込める。
export interface RegisterApplicantPayload {
  fullName: string;
  postalCode: string;
  address: string;
  phone: string;
  email: string;
  agreedTerms: boolean;
}

// 登録済みの方の申込(紹介ページから)。申込者はCookieで判別する。
export interface ApplyPayload {
  caseIds: string[];
  notes?: string;
}
