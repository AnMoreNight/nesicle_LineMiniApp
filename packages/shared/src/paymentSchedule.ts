/**
 * 成果報酬の締め日・支払日の計算。日付はすべて日本時間の暦日を "YYYY-MM-DD"、月を "YYYY-MM" の文字列で扱う。
 *
 * - 締め: 成果発生日(成果条件を達成した日)の月末で締める(成果確定日ではない)
 * - 広告主 → 当社: 翌月20日まで(広告主向け利用規約 第7条第6項)
 * - 当社 → パートナー: 翌月末日。広告主からの入金確認が前提
 * - どちらも、その日が金融機関の休業日なら前営業日
 */

const pad = (n: number) => String(n).padStart(2, "0");

function toUtc(ymd: string): Date {
  return new Date(`${ymd}T00:00:00Z`);
}

function fromUtc(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function addDays(ymd: string, days: number): string {
  const d = toUtc(ymd);
  d.setUTCDate(d.getUTCDate() + days);
  return fromUtc(d);
}

/** その瞬間の日本時間の日付 */
export function jstDate(at: Date = new Date()): string {
  return fromUtc(new Date(at.getTime() + 9 * 60 * 60 * 1000));
}

/** 日本時間のその日の0時(DBの日時と比べるため) */
export function jstStartOfDay(ymd: string): Date {
  return new Date(`${ymd}T00:00:00+09:00`);
}

/** "YYYY-MM-DD" の形で、実在する日付か */
export function isValidYmd(value: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const d = toUtc(value);
  return !Number.isNaN(d.getTime()) && fromUtc(d) === value;
}

export function closingMonthOf(ymd: string): string {
  return ymd.slice(0, 7);
}

export function isValidMonth(value: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

export function nextMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return m === 12 ? `${y + 1}-01` : `${y}-${pad(m + 1)}`;
}

/** 月の1日(DBの締め月の値) */
export function firstDayOfMonth(month: string): string {
  return `${month}-01`;
}

function lastDayOfMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return fromUtc(new Date(Date.UTC(y, m, 0)));
}

// ---- 国民の祝日(祝日法) ----

// その月の第n月曜日の日
function nthMonday(year: number, month: number, n: number): number {
  const firstWeekday = new Date(Date.UTC(year, month - 1, 1)).getUTCDay();
  const firstMonday = 1 + ((8 - firstWeekday) % 7);
  return firstMonday + (n - 1) * 7;
}

// 春分日・秋分日(1980〜2099年に有効な近似式。国立天文台の暦要項と一致する)
function vernalEquinox(year: number): number {
  return Math.floor(20.8431 + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4));
}
function autumnalEquinox(year: number): number {
  return Math.floor(23.2488 + 0.242194 * (year - 1980) - Math.floor((year - 1980) / 4));
}

const holidayCache = new Map<number, Set<string>>();

/** その年の休日(国民の祝日・振替休日・国民の休日)。2020年以降の祝日法による。 */
function holidaysOf(year: number): Set<string> {
  const cached = holidayCache.get(year);
  if (cached) return cached;

  const d = (m: number, day: number) => `${year}-${pad(m)}-${pad(day)}`;
  const named = new Set<string>([
    d(1, 1), // 元日
    d(1, nthMonday(year, 1, 2)), // 成人の日
    d(2, 11), // 建国記念の日
    d(2, 23), // 天皇誕生日
    d(3, vernalEquinox(year)), // 春分の日
    d(4, 29), // 昭和の日
    d(5, 3), // 憲法記念日
    d(5, 4), // みどりの日
    d(5, 5), // こどもの日
    d(7, nthMonday(year, 7, 3)), // 海の日
    d(8, 11), // 山の日
    d(9, nthMonday(year, 9, 3)), // 敬老の日
    d(9, autumnalEquinox(year)), // 秋分の日
    d(10, nthMonday(year, 10, 2)), // スポーツの日
    d(11, 3), // 文化の日
    d(11, 23), // 勤労感謝の日
  ]);

  const all = new Set(named);
  // 国民の休日: 前日と翌日が国民の祝日である平日(9月の敬老の日と秋分の日の間など)
  for (const day of named) {
    const between = addDays(day, 1);
    if (!named.has(between) && named.has(addDays(day, 2)) && toUtc(between).getUTCDay() !== 0) all.add(between);
  }
  // 振替休日: 国民の祝日が日曜日なら、その後で最も近い「国民の祝日でない日」
  for (const day of named) {
    if (toUtc(day).getUTCDay() !== 0) continue;
    let next = addDays(day, 1);
    while (named.has(next)) next = addDays(next, 1);
    all.add(next);
  }

  holidayCache.set(year, all);
  return all;
}

/** 金融機関の休業日(土日・国民の祝日・振替休日・国民の休日・12月31日〜1月3日) */
export function isBankHoliday(ymd: string): boolean {
  const weekday = toUtc(ymd).getUTCDay();
  if (weekday === 0 || weekday === 6) return true;
  const md = ymd.slice(5);
  if (md === "12-31" || md === "01-01" || md === "01-02" || md === "01-03") return true;
  return holidaysOf(Number(ymd.slice(0, 4))).has(ymd);
}

/** その日が金融機関の休業日なら前営業日、営業日ならその日 */
export function previousBusinessDay(ymd: string): string {
  let day = ymd;
  while (isBankHoliday(day)) day = addDays(day, -1);
  return day;
}

/** 広告主の入金期日: 締め月の翌月20日(休業日なら前営業日) */
export function advertiserPaymentDueDate(closingMonth: string): string {
  return previousBusinessDay(`${nextMonth(closingMonth)}-20`);
}

/** パートナーへの支払日: 締め月の翌月末日(休業日なら前営業日) */
export function partnerPaymentDate(closingMonth: string): string {
  return previousBusinessDay(lastDayOfMonth(nextMonth(closingMonth)));
}

// 成果地点が未入力の案件で、成果発生日の( )に入れる文面(取引条件③の成果の条件を指す)
export const OUTCOME_POINT_FALLBACK = "③に記載の成果の条件を満たした日";

/**
 * 取引条件⑦「支払期日」の文面(顧問弁護士の確認による)。成果発生日の( )に、案件ごとの成果地点
 * (成果発生日とする時点。例: 商品購入の決済完了日)を入れる。パートナーの紹介URLの「詳細」と管理画面の表示で共通。
 */
export function paymentDueText(outcomePoint?: string | null): string {
  return `成果発生日（${outcomePoint?.trim() || OUTCOME_POINT_FALLBACK}）が属する月の翌月末日（同日が金融機関の休業日である場合は、その前営業日とします。）。`;
}

/**
 * 成果報酬の支払予定日。支払期日は自動で翌月以降にずらさない。
 * - 運営が支払予定日を設定していればその日(広告主からの入金待ちの後など)
 * - 追加請求の成果は、入金確認後に運営が設定するまで未定(null)
 * - 広告主から入金済みなら、成果発生日の月の支払日(その日を過ぎていれば、運営が設定するまで未定)
 * - 入金前でも、広告主の入金期日(翌月20日)まではその支払日を予定として案内する
 * - 入金期日を過ぎても入金がなければ「広告主からの入金待ち」で未定(null)
 */
export function effectivePartnerPaymentDate(
  item: {
    outcomeDate: string;
    advertiserPaid: boolean;
    scheduledPaymentDate: string | null;
    extraBilling: boolean;
  },
  today: string,
): string | null {
  if (item.scheduledPaymentDate) return item.scheduledPaymentDate;
  if (item.extraBilling) return null;
  const month = closingMonthOf(item.outcomeDate);
  const original = partnerPaymentDate(month);
  if (item.advertiserPaid) return today <= original ? original : null;
  return today <= advertiserPaymentDueDate(month) ? original : null;
}

/** 広告主の入金期日を過ぎても入金がない(広告主からの入金待ち) */
export function isAwaitingAdvertiserPayment(
  item: { outcomeDate: string; advertiserPaid: boolean; extraBillingDueDate: string | null },
  today: string,
): boolean {
  if (item.advertiserPaid) return false;
  const due = item.extraBillingDueDate ?? advertiserPaymentDueDate(closingMonthOf(item.outcomeDate));
  return today > due;
}

/** 日本時間のその日の指定した時刻(自動通知を送る時刻など) */
export function jstAt(ymd: string, hour: number): Date {
  return new Date(`${ymd}T${pad(hour)}:00:00+09:00`);
}

/** 承認期限: 基準日(成果発生日)から days 日経過する日。この日が終わるまでに承認・否認がなければみなし承認。 */
export function approvalDeadlineFrom(baseDate: string, days: number): string {
  return addDays(baseDate, days);
}

/** "2026-12" → "2026年12月" */
export function formatMonthJa(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${y}年${m}月`;
}

/** "2027-01-29" → "2027年1月29日" */
export function formatYmdJa(ymd: string): string {
  const [y, m, d] = ymd.split("-").map(Number);
  return `${y}年${m}月${d}日`;
}
