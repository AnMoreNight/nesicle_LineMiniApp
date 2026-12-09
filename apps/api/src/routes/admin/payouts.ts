import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";
import { Prisma, prisma } from "@nesicle/db";
import { isValidYmd, jstDate, PAYOUT_METHOD_LABEL_JA } from "@nesicle/shared";
import { requireAdmin } from "../../lib/auth.js";
import { toCsv } from "../../lib/csv.js";
import { notifyReferrer } from "../../lib/lineNotify.js";
import type { Who } from "../../lib/outcome.js";
import { cancelPayout, loadPartnerPayouts, PaymentError, payPartner, setPaymentDate } from "../../lib/payments.js";

/**
 * パートナーへの支払(成果発生日の月末締め・翌月末日払い。広告主からの入金確認が前提)。
 * パートナー × 支払予定日ごとに、成果報酬・追加報酬を合算して支払い(相殺する返還は差し引く)、支払った時点で
 * 支払記録(PayoutRequest)を作る。入金待ちで支払予定日が未定のものは、入金確認後に運営が支払予定日を設定する。
 * 旧方式の振込申請(scheduledDate が null の記録)も、未払いのものを支払えるよう残している。
 */

const recordInclude = {
  user: { include: { referrerProfile: { include: { bankAccount: true } } } },
  applications: { include: { case: true, applicant: true } },
  adjustments: true,
} satisfies Prisma.PayoutRequestInclude;

const ymd = z.string().refine(isValidYmd, "日付を入力してください。");

const paySchema = z.object({
  userId: z.string().min(1),
  scheduledDate: ymd,
  // 広告主からの入金が未確認の報酬も含めて支払う(当社の判断による立替払い)
  includeUnreceived: z.boolean().default(false),
});

const scheduleSchema = z.object({
  userId: z.string().min(1),
  date: ymd,
  applicationIds: z.array(z.string()).default([]),
  adjustmentIds: z.array(z.string()).default([]),
  allowUnreceived: z.boolean().default(false),
});

const adminWho = (request: FastifyRequest): Who => ({ actor: "ADMIN", actorName: request.adminName });

function paymentFailure(reply: FastifyReply, err: unknown) {
  if (err instanceof PaymentError) return reply.code(409).send({ error: err.message });
  throw err;
}

export default async function adminPayoutsRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAdmin);

  // パートナー × 支払予定日ごとの支払予定、入金待ち(支払予定日が未定)、支払の対象外(保留等)、未精算の返還
  app.get("/api/admin/payouts", async () => {
    const data = await loadPartnerPayouts();
    const missingOutcomeDateCount = await prisma.application.count({ where: { rewardStatus: "CONFIRMED", outcomeDate: null } });
    return { ...data, missingOutcomeDateCount };
  });

  // 支払予定日を設定する(入金確認後)。パートナーに通知する
  app.post("/api/admin/payouts/schedule", async (request, reply) => {
    const parsed = scheduleSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "入力内容を確認してください。" });
    }
    if (parsed.data.date < jstDate()) return reply.code(400).send({ error: "支払予定日は今日以降の日付にしてください。" });
    try {
      return await setPaymentDate(parsed.data, adminWho(request));
    } catch (err) {
      return paymentFailure(reply, err);
    }
  });

  // パートナーの、その支払日の報酬を支払済みにする(合算して1件の支払記録にする)
  app.post("/api/admin/payouts/pay", async (request, reply) => {
    const parsed = paySchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "入力内容を確認してください。" });
    }
    try {
      return await payPartner(parsed.data, adminWho(request));
    } catch (err) {
      return paymentFailure(reply, err);
    }
  });

  // 支払済みにしたのを取り消す(誤って記録したとき)。毎月の支払の記録だけ。
  app.post("/api/admin/payouts/:id/cancel", async (request, reply) => {
    const { id } = request.params as { id: string };
    try {
      await cancelPayout(id, adminWho(request));
    } catch (err) {
      return paymentFailure(reply, err);
    }
    return { ok: true };
  });

  // 支払記録の一覧(毎月の支払と、旧方式の振込申請)
  app.get("/api/admin/payout-requests", async () => {
    return prisma.payoutRequest.findMany({ include: recordInclude, orderBy: { requestedAt: "desc" } });
  });

  // 支払記録と支払予定のCSV(振込・ギフト送付の作業用)
  app.get("/api/admin/payouts/export.csv", async (_request, reply) => {
    const data = await loadPartnerPayouts();
    const rows: Array<Array<string | number>> = [];
    for (const g of data.groups) {
      for (const l of [...g.lines, ...g.offsets]) {
        rows.push([
          "支払予定",
          g.scheduledDate,
          g.displayName,
          g.fullName,
          g.method ? PAYOUT_METHOD_LABEL_JA[g.method] : "未登録",
          g.destination,
          l.inquiryNumber,
          l.caseTitle,
          l.companyName,
          l.kind === "REWARD" ? "成果報酬" : l.kind === "ADDITIONAL" ? "追加報酬" : "返還の相殺",
          l.amount ?? "",
          l.advertiserPaid ? "入金確認済み" : "入金待ち",
        ]);
      }
    }
    for (const w of data.waiting) {
      for (const l of w.lines) {
        rows.push(["入金待ち(未定)", "", w.displayName, w.fullName, "", "", l.inquiryNumber, l.caseTitle, l.companyName, l.kind === "REWARD" ? "成果報酬" : "追加報酬", l.amount ?? "", l.advertiserPaid ? "入金確認済み" : "入金待ち"]);
      }
    }
    const records = await prisma.payoutRequest.findMany({ include: recordInclude, orderBy: { requestedAt: "desc" } });
    for (const r of records) {
      rows.push([
        r.status === "PAID" ? "支払済み" : "振込申請中(旧方式)",
        r.paidAt?.toISOString() ?? r.requestedAt.toISOString(),
        r.user.displayName,
        r.user.referrerProfile?.fullName ?? "",
        PAYOUT_METHOD_LABEL_JA[r.method],
        r.destination,
        "",
        r.applications.map((a) => a.case.title).join(" / "),
        "",
        "支払記録",
        r.amount,
        "",
      ]);
    }
    const csv = toCsv(
      ["区分", "支払予定日・支払日時", "パートナー", "氏名", "受取方法", "受取先", "お問い合わせ番号", "案件", "掲載企業", "内容", "金額", "広告主からの入金"],
      rows,
    );
    reply.header("Content-Type", "text/csv; charset=utf-8");
    reply.header("Content-Disposition", `attachment; filename="payouts.csv"`);
    return csv;
  });

  // 旧方式の振込申請(未払い)を支払済みにする
  app.post("/api/admin/payout-requests/:id/pay", async (request, reply) => {
    const { id } = request.params as { id: string };
    const payoutRequest = await prisma.payoutRequest.findUnique({ where: { id } });
    if (!payoutRequest) return reply.code(404).send({ error: "振込申請が見つかりません。" });
    if (payoutRequest.status === "PAID") return reply.code(409).send({ error: "すでに支払済みです。" });

    // 申込側を先に更新する(後段の include が支払済み反映後の申込を返すように)。
    const [, updated] = await prisma.$transaction([
      prisma.application.updateMany({ where: { payoutRequestId: id }, data: { rewardStatus: "PAID" } }),
      prisma.payoutRequest.update({
        where: { id },
        data: { status: "PAID", paidAt: new Date() },
        include: recordInclude,
      }),
    ]);

    await notifyReferrer(
      payoutRequest.userId,
      `報酬をお支払いしました(${payoutRequest.amount.toLocaleString("ja-JP")}円・${PAYOUT_METHOD_LABEL_JA[payoutRequest.method]})。`,
    );
    return updated;
  });
}
