import { prisma, type Prisma } from "@nesicle/db";

/**
 * 申込の履歴(報告・回答とその変更、自動通知、運営の操作、金額の変更など)。管理画面の「履歴」に表示する。
 * 誰が: パートナー / 広告主 / 運営(管理者名つき) / システム(自動処理)
 */
export type EventActor = "PARTNER" | "ADVERTISER" | "ADMIN" | "SYSTEM";

export interface EventInput {
  actor: EventActor;
  actorName?: string;
  type: string;
  message: string;
  data?: Prisma.InputJsonValue;
}

type EventDb = Pick<Prisma.TransactionClient, "applicationEvent">;

export async function logEvent(applicationId: string, e: EventInput, db: EventDb = prisma): Promise<void> {
  await db.applicationEvent.create({
    data: {
      applicationId,
      actor: e.actor,
      actorName: e.actorName ?? "",
      type: e.type,
      message: e.message,
      data: e.data,
    },
  });
}

/** 運営の操作として記録するときの、操作した管理者 */
export interface AdminActor {
  actor: "ADMIN";
  actorName: string;
}
