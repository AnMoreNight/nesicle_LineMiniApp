import type { FastifyInstance } from "fastify";
import { prisma } from "@nesicle/db";
import type { CasePreviewDto } from "@nesicle/shared";
import { env } from "../env.js";
import { verifyCasePreviewToken } from "../lib/previewToken.js";
import { isCaseOpen } from "../lib/caseAvailability.js";
import { serializeCaseDetail, serializeLandingCase, serializeReferralLinkCase } from "../lib/serialize.js";

// 案件のプレビュー(公開前に、広告主に掲載内容を確認していただくページ。ログイン不要)。
// 管理画面で発行したURLの目印で開く。下書き・停止中の案件も表示する(紹介・申込はできない)。
export default async function previewRoutes(app: FastifyInstance) {
  app.get("/api/preview/cases/:token", async (request, reply) => {
    const { token } = request.params as { token: string };
    const preview = verifyCasePreviewToken(token);
    if (!preview) {
      return reply.code(404).send({ error: "プレビューURLの有効期限が切れているか、URLが正しくありません。" });
    }
    const c = await prisma.case.findUnique({ where: { id: preview.caseId }, include: { company: true } });
    if (!c) {
      return reply.code(404).send({ error: "この案件は削除されています。" });
    }
    const dto: CasePreviewDto = {
      status: c.status,
      listingEnded: !!c.listingEndDate && !isCaseOpen({ status: "PUBLISHED", listingEndDate: c.listingEndDate }),
      expiresAt: preview.expiresAt.toISOString(),
      detail: serializeCaseDetail(c),
      linkCase: serializeReferralLinkCase(c),
      landing: serializeLandingCase(c),
      digitalGiftEnabled: env.digitalGiftEnabled,
    };
    // 修正後に開き直したとき、古い内容が表示されないように
    reply.header("Cache-Control", "no-store");
    return dto;
  });
}
