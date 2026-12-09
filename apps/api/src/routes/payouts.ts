import type { FastifyInstance } from "fastify";
import { prisma } from "@nesicle/db";
import type { PayoutRequestDto } from "@nesicle/shared";
import { requireAgreedReferrer } from "../lib/auth.js";

function toDto(p: {
  id: string;
  amount: number;
  method: PayoutRequestDto["method"];
  status: PayoutRequestDto["status"];
  requestedAt: Date;
  paidAt: Date | null;
  scheduledDate: Date | null;
  applications: Array<{ rewardAmount: number | null; outcomeDate: Date | null; case: { title: string } }>;
}): PayoutRequestDto {
  const months = [...new Set(p.applications.map((a) => a.outcomeDate?.toISOString().slice(0, 7)).filter((m): m is string => Boolean(m)))].sort();
  return {
    id: p.id,
    amount: p.amount,
    method: p.method,
    status: p.status,
    requestedAt: p.requestedAt.toISOString(),
    paidAt: p.paidAt?.toISOString() ?? null,
    scheduledDate: p.scheduledDate ? p.scheduledDate.toISOString().slice(0, 10) : null,
    months,
    applications: p.applications.map((a) => ({ caseTitle: a.case.title, rewardAmount: a.rewardAmount })),
  };
}

export default async function payoutsRoutes(app: FastifyInstance) {
  // 報酬の支払履歴(毎月の支払と、旧方式の振込申請)。返還を相殺した支払は、相殺後の金額
  app.get("/api/me/payout-requests", { preHandler: requireAgreedReferrer }, async (request) => {
    const requests = await prisma.payoutRequest.findMany({
      where: { userId: request.referrerUserId },
      include: { applications: { include: { case: true } } },
      orderBy: { requestedAt: "desc" },
    });
    return requests.map(toDto);
  });

  // 振込申請は廃止(報酬は毎月の支払日に、登録した受取方法でお支払いする)。古い画面から呼ばれた場合の案内。
  app.post("/api/me/payout-requests", { preHandler: requireAgreedReferrer }, async (_request, reply) => {
    return reply.code(410).send({
      error: "振込申請は不要になりました。確定した報酬は、毎月の支払日に登録した受取方法でお支払いします。",
    });
  });
}
