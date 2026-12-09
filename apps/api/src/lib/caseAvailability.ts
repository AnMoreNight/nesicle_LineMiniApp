import type { Prisma } from "@nesicle/db";
import { jstDate } from "@nesicle/shared";

// 案件を紹介・申込できるか。公開中で、掲載終了日(その日まで)を過ぎていないもの。
// 掲載終了日の翌日からは、新しい紹介URLの発行・紹介ページからの申込を受け付けない。

const dateOfYmd = (ymd: string) => new Date(`${ymd}T00:00:00.000Z`);

export function openCaseWhere(today: string = jstDate()): Prisma.CaseWhereInput {
  return { status: "PUBLISHED", OR: [{ listingEndDate: null }, { listingEndDate: { gte: dateOfYmd(today) } }] };
}

export function isCaseOpen(c: { status: string; listingEndDate: Date | null }, today: string = jstDate()): boolean {
  if (c.status !== "PUBLISHED") return false;
  return !c.listingEndDate || c.listingEndDate.toISOString().slice(0, 10) >= today;
}
