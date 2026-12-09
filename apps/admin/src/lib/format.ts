export function formatYen(amount: number | null | undefined): string {
  if (amount === null || amount === undefined) return "-";
  return `¥${amount.toLocaleString("ja-JP")}`;
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleDateString("ja-JP", { year: "numeric", month: "2-digit", day: "2-digit" });
}

// 日付だけの値(DB の DATE 型。UTC 0時で届く)。閲覧する端末のタイムゾーンで日付がずれないよう UTC で表示する。
export function formatDateOnly(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleDateString("ja-JP", { timeZone: "UTC", year: "numeric", month: "2-digit", day: "2-digit" });
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return "-";
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleString("ja-JP", {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// "2026-12" → "2026年12月"
export function formatMonth(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${y}年${m}月`;
}

// "2027-01-29" → "2027/01/29"(日付だけの文字列。タイムゾーンで日付がずれないよう文字列のまま組み立てる)
export function formatYmd(ymd: string | null | undefined): string {
  if (!ymd) return "-";
  return ymd.slice(0, 10).replace(/-/g, "/");
}

// datetime-local の入力欄の値(端末の時刻)。初期値に「今」を入れるときに使う
export function toDatetimeLocal(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

// 日本時間の今日 (YYYY-MM-DD)
export function todayJst(): string {
  return new Date(Date.now() + 9 * 60 * 60 * 1000).toISOString().slice(0, 10);
}
