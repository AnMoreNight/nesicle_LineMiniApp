import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { prisma } from "@nesicle/db";
import { formatYmdJa, isValidMonth, isValidYmd, jstDate } from "@nesicle/shared";
import { requireAdmin } from "../../lib/auth.js";
import { toCsv } from "../../lib/csv.js";
import { logEvent } from "../../lib/events.js";
import { dateOfYmd, type Who } from "../../lib/outcome.js";
import { billingTargetWhere, loadBilling, monthOf, nextBillingDueDate } from "../../lib/payments.js";

/**
 * 広告主(掲載企業)からの入金の管理。成果発生日の月末で締め、翌月20日(金融機関の休業日なら前営業日)までに
 * 入金してもらう(広告主向け利用規約 第7条第6項)。掲載企業 × 締め月ごとに、確定した成果報酬の合計と入金状況を出す。
 * 入金期日を過ぎてから判明した成果は、運営が追加請求として別の期日で請求する(支払期日は自動でずらさない)。
 * 後から確定した追加報酬(第7条第13項)も、期日を決めて請求する。金額は成果報酬のみ(利用料金・消費税は含まない)。
 */

const groupSchema = z.object({
  kind: z.enum(["REGULAR", "EXTRA", "ADDITIONAL"]).default("REGULAR"),
  companyId: z.string().min(1),
  closingMonth: z.string().refine(isValidMonth, "締め月を指定してください。").nullable().optional(),
  dueDate: z.string().refine(isValidYmd, "期日を指定してください。").nullable().optional(),
});

const extraSchema = z.object({
  applicationIds: z.array(z.string()).min(1, "対象の成果を選んでください。"),
  // 追加請求の期日(null で追加請求を取り消して通常の請求に戻す)
  dueDate: z.string().refine(isValidYmd, "期日を入力してください。").nullable(),
});

const adminWho = (request: FastifyRequest): Who => ({ actor: "ADMIN", actorName: request.adminName });

export default async function adminAdvertiserPaymentsRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAdmin);

  app.get("/api/admin/advertiser-payments", async (request) => {
    const { month } = request.query as { month?: string };
    const today = jstDate();
    const groups = await loadBilling(month && isValidMonth(month) ? month : null, today);
    const monthsWithData = await prisma.application.findMany({
      where: { rewardStatus: { in: ["CONFIRMED", "PAID"] }, outcomeDate: { not: null } },
      select: { outcomeDate: true },
      distinct: ["outcomeDate"],
    });
    const months = [...new Set(monthsWithData.map((a) => monthOf(a.outcomeDate)!))].sort((x, y) => y.localeCompare(x));
    return { today, months, groups, nextDueDate: nextBillingDueDate(today) };
  });

  async function setReceived(request: FastifyRequest, received: boolean) {
    const parsed = groupSchema.safeParse(request.body);
    if (!parsed.success) return { status: 400, body: { error: parsed.error.issues[0]?.message ?? "入力内容を確認してください。" } };
    const g = parsed.data;
    if (g.kind !== "ADDITIONAL" && !g.closingMonth) return { status: 400, body: { error: "締め月を指定してください。" } };
    if (g.kind !== "REGULAR" && !g.dueDate) return { status: 400, body: { error: "期日を指定してください。" } };
    const target = billingTargetWhere({ kind: g.kind, companyId: g.companyId, closingMonth: g.closingMonth, dueDate: g.dueDate });
    const now = new Date();
    let count = 0;
    if (target.apps) {
      const apps = await prisma.application.findMany({
        where: {
          ...target.apps,
          ...(received ? { advertiserPaidAt: null } : { advertiserPaidAt: { not: null }, payoutRequestId: null, rewardStatus: "CONFIRMED" }),
        },
        select: { id: true },
      });
      await prisma.application.updateMany({
        where: { id: { in: apps.map((a) => a.id) } },
        data: { advertiserPaidAt: received ? now : null },
      });
      for (const a of apps) {
        await logEvent(a.id, { ...adminWho(request), type: "PAYMENT", message: received ? "広告主からの入金を確認" : "広告主からの入金確認を取り消し" });
      }
      count += apps.length;
    }
    if (target.adjustments) {
      const adjs = await prisma.rewardAdjustment.findMany({
        where: { ...target.adjustments, ...(received ? { advertiserPaidAt: null } : { advertiserPaidAt: { not: null }, status: "OPEN" }) },
        select: { id: true, applicationId: true, amount: true },
      });
      await prisma.rewardAdjustment.updateMany({ where: { id: { in: adjs.map((x) => x.id) } }, data: { advertiserPaidAt: received ? now : null } });
      for (const x of adjs) {
        await logEvent(x.applicationId, {
          ...adminWho(request),
          type: "PAYMENT",
          message: `追加報酬(${x.amount.toLocaleString("ja-JP")}円)の広告主からの入金${received ? "を確認" : "確認を取り消し"}`,
        });
      }
      count += adjs.length;
    }
    if (count === 0) {
      return {
        status: 409,
        body: { error: received ? "入金を確認する対象がありません。" : "取り消せる入金確認がありません(パートナーへ支払済みの分は取り消せません)。" },
      };
    }
    return { status: 200, body: { ok: true, count } };
  }

  // 入金を確認した(グループのうち、まだ入金確認していない金額確定済みのものすべて)
  app.post("/api/admin/advertiser-payments/receive", async (request, reply) => {
    const r = await setReceived(request, true);
    return reply.code(r.status).send(r.body);
  });

  // 入金の確認を取り消す(誤って記録したとき)。パートナーへ支払済みの分は取り消せない。
  app.post("/api/admin/advertiser-payments/unreceive", async (request, reply) => {
    const r = await setReceived(request, false);
    return reply.code(r.status).send(r.body);
  });

  // 追加請求: 入金期日を過ぎてから判明した成果を、別の期日で請求する(dueDate が null なら取り消し)
  app.post("/api/admin/advertiser-payments/extra-billing", async (request, reply) => {
    const parsed = extraSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "入力内容を確認してください。" });
    }
    const { applicationIds, dueDate } = parsed.data;
    const apps = await prisma.application.findMany({
      where: { id: { in: applicationIds }, rewardStatus: "CONFIRMED", advertiserPaidAt: null, payoutRequestId: null },
      select: { id: true },
    });
    if (apps.length !== applicationIds.length) {
      return reply.code(409).send({ error: "入金確認済み・支払済みの成果は、追加請求にできません。" });
    }
    await prisma.application.updateMany({
      where: { id: { in: applicationIds } },
      data: { extraBillingDueDate: dueDate ? dateOfYmd(dueDate) : null },
    });
    for (const id of applicationIds) {
      await logEvent(id, {
        ...adminWho(request),
        type: "PAYMENT",
        message: dueDate ? `追加請求にした(広告主の入金期日 ${formatYmdJa(dueDate)})` : "追加請求を取り消し(通常の請求に戻す)",
      });
    }
    return { ok: true, count: applicationIds.length };
  });

  // 入金管理のCSV(請求書の作成用)
  app.get("/api/admin/advertiser-payments/export.csv", async (request, reply) => {
    const { month } = request.query as { month?: string };
    const groups = await loadBilling(month && isValidMonth(month) ? month : null);
    const kindLabel = { REGULAR: "毎月の請求", EXTRA: "追加請求", ADDITIONAL: "追加報酬" } as const;
    const rows = groups.flatMap((g) =>
      g.lines.map((l) => [
        kindLabel[g.kind],
        g.companyName,
        g.closingMonth ?? "",
        g.dueDate,
        l.inquiryNumber,
        l.caseTitle,
        l.applicantName,
        l.referrerName,
        l.outcomeDate ?? "",
        l.amount ?? "金額未確定",
        l.reason,
        l.advertiserPaidAt ?? "",
      ]),
    );
    const csv = toCsv(
      ["区分", "掲載企業", "締め月", "入金期日", "お問い合わせ番号", "案件", "申込者", "パートナー", "成果発生日", "成果報酬(税込)", "内容", "入金確認日時"],
      rows,
    );
    reply.header("Content-Type", "text/csv; charset=utf-8");
    reply.header("Content-Disposition", `attachment; filename="advertiser-payments.csv"`);
    return csv;
  });
}
