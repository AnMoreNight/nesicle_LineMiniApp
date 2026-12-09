import type { FastifyInstance } from "fastify";
import { z } from "zod";
import { prisma } from "@nesicle/db";
import type { PayoutMethodDto } from "@nesicle/shared";
import { requireAgreedReferrer } from "../lib/auth.js";
import { env } from "../env.js";
import { effectivePayoutMethod } from "../lib/outcome.js";

const profileSchema = z.object({
  fullName: z.string().min(1).max(60),
  phone: z.string().min(1).max(30),
  email: z.string().email(),
  postalCode: z.string().max(10).default(""),
  address: z.string().min(1).max(200),
});

const bankAccountSchema = z.object({
  bankName: z.string().trim().min(1, "金融機関名を入力してください。").max(60),
  branchName: z.string().trim().min(1, "支店名を入力してください。").max(60),
  accountType: z.enum(["ORDINARY", "CHECKING"]),
  accountNumber: z.string().trim().min(1, "口座番号を入力してください。").max(20),
  accountHolder: z.string().trim().min(1, "口座名義を入力してください。").max(60),
});

// 報酬の受取方法(銀行振込またはデジタルギフト)。支払は毎月、ここで登録した方法で行う。
const payoutMethodSchema = z.discriminatedUnion("method", [
  z.object({ method: z.literal("BANK_TRANSFER"), bankAccount: bankAccountSchema }),
  z.object({
    method: z.literal("DIGITAL_GIFT"),
    giftEmail: z.string().trim().email("デジタルギフトを受け取るメールアドレスを正しく入力してください。").max(200),
  }),
]);

async function ensureProfile(userId: string) {
  return prisma.referrerProfile.upsert({ where: { userId }, update: {}, create: { userId } });
}

export default async function profileRoutes(app: FastifyInstance) {
  app.get("/api/me/profile", { preHandler: requireAgreedReferrer }, async (request) => {
    const profile = await ensureProfile(request.referrerUserId);
    const user = await prisma.user.findUniqueOrThrow({ where: { id: request.referrerUserId } });
    return {
      displayName: user.displayName,
      fullName: profile.fullName,
      phone: profile.phone,
      email: profile.email,
      postalCode: profile.postalCode,
      address: profile.address,
    };
  });

  app.put("/api/me/profile", { preHandler: requireAgreedReferrer }, async (request, reply) => {
    const parsed = profileSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "入力内容を確認してください。" });
    }
    await prisma.referrerProfile.upsert({
      where: { userId: request.referrerUserId },
      update: parsed.data,
      create: { userId: request.referrerUserId, ...parsed.data },
    });
    return { ok: true };
  });

  app.get("/api/me/payout-method", { preHandler: requireAgreedReferrer }, async (request) => {
    const profile = await prisma.referrerProfile.findUnique({
      where: { userId: request.referrerUserId },
      include: { bankAccount: true },
    });
    const bank = profile?.bankAccount;
    const dto: PayoutMethodDto = {
      method: effectivePayoutMethod(profile),
      bankAccount: bank
        ? {
            bankName: bank.bankName,
            branchName: bank.branchName,
            accountType: bank.accountType,
            accountNumber: bank.accountNumber,
            accountHolder: bank.accountHolder,
          }
        : null,
      giftEmail: profile?.giftEmail ?? "",
      profileEmail: profile?.email ?? "",
      // 初期リリースは銀行振込のみ。デジタルギフトは提携先が決まってから選べるようにする
      availableMethods: env.digitalGiftEnabled ? ["BANK_TRANSFER", "DIGITAL_GIFT"] : ["BANK_TRANSFER"],
    };
    return dto;
  });

  app.put("/api/me/payout-method", { preHandler: requireAgreedReferrer }, async (request, reply) => {
    const parsed = payoutMethodSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "入力内容を確認してください。" });
    }
    const data = parsed.data;
    if (data.method === "DIGITAL_GIFT" && !env.digitalGiftEnabled) {
      return reply.code(400).send({ error: "現在、デジタルギフトでの受け取りはご利用いただけません。" });
    }
    const profile = await ensureProfile(request.referrerUserId);
    if (data.method === "BANK_TRANSFER") {
      await prisma.$transaction([
        prisma.bankAccount.upsert({
          where: { referrerProfileId: profile.id },
          update: data.bankAccount,
          create: { referrerProfileId: profile.id, ...data.bankAccount },
        }),
        prisma.referrerProfile.update({ where: { id: profile.id }, data: { payoutMethod: "BANK_TRANSFER" } }),
      ]);
    } else {
      // 銀行口座の登録は消さずに残す(受取方法を銀行振込に戻すときに使える)
      await prisma.referrerProfile.update({
        where: { id: profile.id },
        data: { payoutMethod: "DIGITAL_GIFT", giftEmail: data.giftEmail },
      });
    }
    return { ok: true };
  });

  app.get("/api/me/bank-account", { preHandler: requireAgreedReferrer }, async (request, reply) => {
    const profile = await prisma.referrerProfile.findUnique({
      where: { userId: request.referrerUserId },
      include: { bankAccount: true },
    });
    if (!profile?.bankAccount) {
      return reply.code(404).send({ error: "振込先口座が未登録です。" });
    }
    return profile.bankAccount;
  });

  // 以前の画面(振込先口座の登録)から呼ばれる。受取方法が未登録なら銀行振込として登録する。
  app.put("/api/me/bank-account", { preHandler: requireAgreedReferrer }, async (request, reply) => {
    const parsed = bankAccountSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.code(400).send({ error: parsed.error.issues[0]?.message ?? "入力内容を確認してください。" });
    }
    const profile = await ensureProfile(request.referrerUserId);
    await prisma.bankAccount.upsert({
      where: { referrerProfileId: profile.id },
      update: parsed.data,
      create: { referrerProfileId: profile.id, ...parsed.data },
    });
    if (!profile.payoutMethod) {
      await prisma.referrerProfile.update({ where: { id: profile.id }, data: { payoutMethod: "BANK_TRANSFER" } });
    }
    return { ok: true };
  });
}
