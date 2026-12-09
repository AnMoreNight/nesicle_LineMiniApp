import { prisma } from "@nesicle/db";
import { env } from "../env.js";

/**
 * Pushes a LINE message to a referrer via the LINE Messaging API (a separate channel from LINE
 * Login — https://developers.line.biz/en/docs/messaging-api/). OPTAS isn't a daily-use service,
 * so important status changes (申込発生・進捗確認・成果確定・支払) are pushed here rather than
 * relying on the user to reopen the mini app. The partner must have added the LINE Official
 * Account of that channel as a friend to receive pushes.
 *
 * Until LINE_MESSAGING_CHANNEL_ACCESS_TOKEN is configured this safely no-ops and just logs, so
 * every call site is already wired up and starts delivering once the credential is added.
 * Never throws — a failed push must not break the request that triggered it. Returns whether the
 * message was actually accepted by LINE.
 */
export async function notifyReferrer(userId: string, message: string): Promise<boolean> {
  if (!env.lineMessagingChannelAccessToken) {
    console.log(`[lineNotify] (not configured, skipped) userId=${userId}: ${message}`);
    return false;
  }
  try {
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { lineUserId: true, withdrawnAt: true } });
    // Only real LINE user IDs ("U" + 32 hex chars) can receive pushes — dev-login / test users are skipped.
    // Withdrawn partners get no messages.
    if (!user || !/^U[0-9a-f]{32}$/.test(user.lineUserId) || user.withdrawnAt) return false;
    const res = await fetch("https://api.line.me/v2/bot/message/push", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${env.lineMessagingChannelAccessToken}`,
      },
      body: JSON.stringify({
        to: user.lineUserId,
        messages: [{ type: "text", text: message }],
      }),
    });
    if (!res.ok) {
      console.error(`[lineNotify] push failed (${res.status}):`, await res.text().catch(() => ""));
      return false;
    }
    return true;
  } catch (err) {
    console.error("[lineNotify] push failed:", err);
    return false;
  }
}

/** 送信結果の表示用(履歴に残す) */
export function lineResultLabel(sent: boolean): string {
  if (sent) return "LINE送信済み";
  return env.lineMessagingChannelAccessToken ? "LINE未送信(送信失敗または友だち未追加)" : "LINE未送信(LINE通知が未設定)";
}
