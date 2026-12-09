import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "@nesicle/db";
import { generateReferralCode } from "@nesicle/shared";
import type { ReferralLinkDto } from "@nesicle/shared";
import { env } from "../env.js";
import { requireAgreedReferrer } from "../lib/auth.js";
import { serializeReferralLinkCase } from "../lib/serialize.js";
import { openCaseWhere } from "../lib/caseAvailability.js";

const createSchema = z.object({
  caseIds: z.array(z.string().min(1)).min(1, "案件を1件以上選択してください。"),
});

async function createUniqueCode(): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = generateReferralCode();
    const existing = await prisma.referralLink.findUnique({ where: { code } });
    if (!existing) return code;
  }
  throw new Error("Failed to generate a unique referral code");
}

function toDto(
  link: {
    id: string;
    code: string;
    createdAt: Date;
    cases: { case: Parameters<typeof serializeReferralLinkCase>[0] }[];
  },
  referrerName: string,
): ReferralLinkDto {
  return {
    id: link.id,
    code: link.code,
    url: `${env.publicLiffAppUrl}/r/${link.code}`,
    createdAt: link.createdAt.toISOString(),
    cases: link.cases.map((rc) => serializeReferralLinkCase(rc.case)),
    referrerName,
    // 取引条件⑧: デジタルギフトでの支払に対応しているか(初期リリースは銀行振込のみ)
    digitalGiftEnabled: env.digitalGiftEnabled,
  };
}

// 取引条件に記載する紹介者(受託者)の名称: プロフィールの氏名、未登録ならLINEの表示名
async function referrerNameOf(userId: string): Promise<string> {
  const user = await prisma.user.findUnique({ where: { id: userId }, include: { referrerProfile: true } });
  return user?.referrerProfile?.fullName.trim() || user?.displayName || "";
}

export default async function referralLinksRoutes(app: FastifyInstance) {
  app.post("/api/referral-links", { preHandler: requireAgreedReferrer }, async (request, reply) => {
    const parsed = createSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "入力内容を確認してください。" });
    }
    const cases = await prisma.case.findMany({
      where: { id: { in: parsed.data.caseIds }, ...openCaseWhere() },
      include: { company: true },
    });
    if (cases.length !== parsed.data.caseIds.length) {
      return reply.code(400).send({ error: "選択された案件の一部が、公開されていないか掲載が終了しています。" });
    }

    const code = await createUniqueCode();
    const link = await prisma.referralLink.create({
      data: {
        code,
        referrerId: request.referrerUserId,
        cases: { create: parsed.data.caseIds.map((caseId) => ({ caseId })) },
      },
      include: { cases: { include: { case: { include: { company: true } } } } },
    });

    // These cases are now issued as a real referral link, no longer just "pending selection".
    await prisma.referralSelection.deleteMany({
      where: { userId: request.referrerUserId, caseId: { in: parsed.data.caseIds } },
    });

    return toDto({ ...link, cases: link.cases.map((rc) => ({ case: rc.case })) }, await referrerNameOf(request.referrerUserId));
  });

  app.get("/api/me/referral-links", { preHandler: requireAgreedReferrer }, async (request) => {
    const links = await prisma.referralLink.findMany({
      where: { referrerId: request.referrerUserId },
      include: { cases: { include: { case: { include: { company: true } } } } },
      orderBy: { createdAt: "desc" },
    });
    const referrerName = await referrerNameOf(request.referrerUserId);
    return links.map((link) => toDto({ ...link, cases: link.cases.map((rc) => ({ case: rc.case })) }, referrerName));
  });

  app.delete("/api/me/referral-links/:id", { preHandler: requireAgreedReferrer }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const link = await prisma.referralLink.findFirst({
      where: { id, referrerId: request.referrerUserId },
    });
    if (!link) {
      return reply.code(404).send({ error: "紹介URLが見つかりません。" });
    }
    const applicationCount = await prisma.application.count({ where: { referralLinkId: id } });
    if (applicationCount > 0) {
      return reply.code(400).send({ error: "この紹介URLはすでに申込みが発生しているため削除できません。" });
    }
    await prisma.referralLink.delete({ where: { id } });
    return { ok: true };
  });
}
