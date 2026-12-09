import type { FastifyInstance } from "fastify";
import { prisma } from "@nesicle/db";
import { requireAgreedReferrer } from "../lib/auth.js";
import { serializeCaseDetail, serializeCaseSummary } from "../lib/serialize.js";
import { openCaseWhere } from "../lib/caseAvailability.js";

export default async function casesRoutes(app: FastifyInstance) {
  app.get("/api/cases", { preHandler: requireAgreedReferrer }, async () => {
    const cases = await prisma.case.findMany({
      // 掲載終了日を過ぎた案件は表示しない
      where: openCaseWhere(),
      include: { company: true },
      orderBy: { createdAt: "desc" },
    });
    return cases.map(serializeCaseSummary);
  });

  app.get("/api/cases/:id", { preHandler: requireAgreedReferrer }, async (request, reply) => {
    const { id } = request.params as { id: string };
    const c = await prisma.case.findFirst({
      where: { id, ...openCaseWhere() },
      include: { company: true },
    });
    if (!c) {
      return reply.code(404).send({ error: "案件が見つからないか、掲載が終了しました。" });
    }
    return serializeCaseDetail(c);
  });
}
