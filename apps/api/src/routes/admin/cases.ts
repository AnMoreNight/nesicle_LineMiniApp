import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma, Prisma } from "@nesicle/db";
import type { CasePreviewLinkDto } from "@nesicle/shared";
import { env } from "../../env.js";
import { requireAdmin } from "../../lib/auth.js";
import { signCasePreviewToken } from "../../lib/previewToken.js";
import { refreshTracking } from "../../lib/tracking.js";

const caseSchema = z.object({
  companyId: z.string().min(1),
  title: z.string().min(1).max(100),
  category: z.string().min(1).max(30),
  area: z.string().min(1).max(60),
  summary: z.string().min(1).max(200),
  description: z.string().min(1).max(4000),
  eligibilityNotes: z.string().max(1000).default(""),
  ineligibleNotes: z.string().max(1000).default(""),
  rewardTimingNotes: z.string().max(1000).default(""),
  rewardLabel: z.string().min(1).max(60),
  rewardAmount: z.coerce.number().int().min(0),
  landingTitle: z.string().max(100).default(""),
  landingDescription: z.string().max(4000).default(""),
  providerUrl: z
    .string()
    .trim()
    .max(500)
    .refine((v) => v === "" || /^https?:\/\/\S+$/i.test(v), "WebサイトURLは http:// または https:// で始まる形で入力してください。")
    .default(""),
  showProviderUrl: z.boolean().default(false),
  // 取引条件④の期間の終わり。広告主と合意した日付を必ず設定する(顧問弁護士の確認による)。
  listingEndDate: z
    .string({ required_error: "掲載終了日を入力してください。" })
    // 2027-02-30 のような存在しない日は Date が翌月に繰り越すため、日付に戻して一致するかで確かめる
    .refine((v) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
      const d = new Date(`${v}T00:00:00.000Z`);
      return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
    }, "掲載終了日を入力してください。")
    .transform((v) => new Date(`${v}T00:00:00.000Z`)),
  // 取引条件⑥。空なら紹介URLの「詳細」に標準の文面を表示する。
  inspectionDeadline: z.string().trim().max(200).default(""),
  // 取引条件⑦の支払期日「成果発生日(成果地点)が属する月の翌月末日」の成果地点。案件ごとに必ず設定する(顧問弁護士の確認による)。
  outcomePoint: z
    .string({ required_error: "成果地点を入力してください(例: 商品購入の決済完了日)。" })
    .trim()
    .min(1, "成果地点を入力してください(例: 商品購入の決済完了日)。")
    .max(100, "成果地点は100文字以内で入力してください。"),
  // 広告主の承認期限(成果発生日から何日以内)。過ぎても回答がなければみなし承認(広告主向け利用規約 第7条第2項)。
  approvalDays: z.coerce
    .number({ invalid_type_error: "承認期限の日数を入力してください。" })
    .int("承認期限の日数は整数で入力してください。")
    .min(1, "承認期限は1日以上にしてください。")
    .max(90, "承認期限は90日以内にしてください。")
    .default(3),
  // 報酬の決め方: 固定金額 / 算定対象の金額に対する割合(広告主向け利用規約 第7条第3項・第13項)
  rewardType: z.enum(["FIXED", "PERCENTAGE"]).default("FIXED"),
  // 割合(0.01%単位。10% = 1000)
  rewardRateBp: z.coerce.number().int().min(1, "割合は0.01%以上にしてください。").max(10000, "割合は100%以下にしてください。").nullable().default(null),
  // 算定対象(売上金額・契約金額・買取金額・仲介手数料 等)
  rewardBaseLabel: z.string().trim().max(60).default(""),
  rewardBaseTaxMode: z.enum(["TAX_INCLUDED", "TAX_EXCLUDED"]).nullable().default(null),
  // 進捗確認の自動通知(日数・再通知の上限回数)
  progressCheckDays: dayCount("最初の進捗確認までの日数", 1, 60, 3),
  unansweredRecheckDays: dayCount("未回答の再通知までの日数", 1, 60, 3),
  inProgressRecheckDays: dayCount("「日程調整中・進行中」の再通知までの日数", 1, 90, 7),
  unknownRecheckDays: dayCount("「分からない」の再通知までの日数", 1, 90, 7),
  maxRechecks: dayCount("再通知の上限回数", 0, 20, 3),
}).superRefine((c, ctx) => {
  if (c.rewardType !== "PERCENTAGE") return;
  if (!c.rewardRateBp) ctx.addIssue({ code: "custom", message: "割合報酬の割合を入力してください。", path: ["rewardRateBp"] });
  if (!c.rewardBaseLabel) ctx.addIssue({ code: "custom", message: "割合報酬の算定対象を入力してください(例: 売上金額)。", path: ["rewardBaseLabel"] });
  if (!c.rewardBaseTaxMode) ctx.addIssue({ code: "custom", message: "算定対象の金額が税込か税別かを選んでください。", path: ["rewardBaseTaxMode"] });
});

function dayCount(label: string, min: number, max: number, fallback: number) {
  return z.coerce
    .number({ invalid_type_error: `${label}を入力してください。` })
    .int(`${label}は整数で入力してください。`)
    .min(min, `${label}は${min}以上にしてください。`)
    .max(max, `${label}は${max}以下にしてください。`)
    .default(fallback);
}

export default async function adminCasesRoutes(app: FastifyInstance) {
  app.addHook("preHandler", requireAdmin);

  app.get("/api/admin/cases", async (request) => {
    const { status, category } = request.query as { status?: string; category?: string };
    const cases = await prisma.case.findMany({
      where: {
        status: status ? (status as "DRAFT" | "PUBLISHED" | "SUSPENDED") : undefined,
        category: category || undefined,
      },
      include: { company: true },
      orderBy: { createdAt: "desc" },
    });
    return cases;
  });

  app.get("/api/admin/cases/:id", async (request, reply) => {
    const { id } = request.params as { id: string };
    const c = await prisma.case.findUnique({ where: { id }, include: { company: true } });
    if (!c) return reply.code(404).send({ error: "案件が見つかりません。" });
    return c;
  });

  app.post("/api/admin/cases", async (request, reply) => {
    const parsed = caseSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "入力内容を確認してください。" });
    }
    const c = await prisma.case.create({ data: { ...parsed.data, status: "DRAFT" } });
    return c;
  });

  app.put("/api/admin/cases/:id", async (request, reply) => {
    const { id } = request.params as { id: string };
    const parsed = caseSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "入力内容を確認してください。" });
    }
    const c = await prisma.case.update({ where: { id }, data: parsed.data });
    // 進捗確認の日数を変えたら、自動通知の予定を決め直す(通知を止めている申込はそのまま)
    const tracked = await prisma.application.findMany({
      where: { caseId: id, nextCheckAt: { not: null }, checksStoppedAt: null },
      select: { id: true },
    });
    for (const a of tracked) await refreshTracking(a.id);
    return c;
  });

  app.post("/api/admin/cases/:id/publish", async (request) => {
    const { id } = request.params as { id: string };
    return prisma.case.update({ where: { id }, data: { status: "PUBLISHED" } });
  });

  app.post("/api/admin/cases/:id/suspend", async (request) => {
    const { id } = request.params as { id: string };
    return prisma.case.update({ where: { id }, data: { status: "SUSPENDED" } });
  });

  // 公開前に広告主に掲載内容を確認していただくためのプレビューURL(ログイン不要・有効期限30日)。
  // 表示するのは開いた時点の保存済みの内容なので、修正後に発行し直す必要はない。
  app.post("/api/admin/cases/:id/preview-link", async (request, reply) => {
    const { id } = request.params as { id: string };
    const c = await prisma.case.findUnique({ where: { id }, select: { id: true } });
    if (!c) {
      return reply.code(404).send({ error: "案件が見つかりません。" });
    }
    const { token, expiresAt } = signCasePreviewToken(c.id);
    const dto: CasePreviewLinkDto = {
      url: `${env.publicLiffAppUrl}/preview/${token}`,
      expiresAt: expiresAt.toISOString(),
      guideUrl: `${env.publicLiffAppUrl}/guide/case-sheet`,
    };
    return dto;
  });

  app.delete("/api/admin/cases/:id", async (request, reply) => {
    const { id } = request.params as { id: string };
    try {
      await prisma.case.delete({ where: { id } });
    } catch (err) {
      // FK violation — this case has referral links or applications tied to it already.
      // Deleting those too would destroy real referral/reward history, so refuse and point
      // the admin at "suspend" (soft-delete) instead of silently cascading.
      if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2003") {
        return reply
          .code(409)
          .send({ error: "この案件は紹介URLまたは申込に紐づいているため削除できません。代わりに「停止する」を使用してください。" });
      }
      throw err;
    }
    return { ok: true };
  });
}
