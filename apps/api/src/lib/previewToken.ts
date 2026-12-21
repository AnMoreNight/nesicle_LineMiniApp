import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "../env.js";

// 案件のプレビューURL(公開前に、広告主に掲載内容を確認していただくページ。ログイン不要)の目印。
// 「案件ID-有効期限-署名」の形で、DBには保存しない。期限が切れたら管理画面から発行し直す。
// URLに入れてメール等で送るため短くする(JWTは約200文字で、APIの経路の長さの上限(100文字)も超える)。
// 鍵は他のトークン(パートナーのログイン等)と分け、互いに使い回せないようにする。

export const CASE_PREVIEW_TTL_DAYS = 30;

const TOKEN_PATTERN = /^([A-Za-z0-9-]{1,64})-([0-9a-z]{1,10})-([0-9a-f]{32})$/;

// 署名: HMAC-SHA256 の先頭128ビット(16進数32文字)。英数字だけにして、URLの自動リンクで途切れないようにする。
function signature(body: string): string {
  return createHmac("sha256", `${env.jwtSecret}:case-preview`).update(body).digest("hex").slice(0, 32);
}

export function signCasePreviewToken(caseId: string, now: number = Date.now()): { token: string; expiresAt: Date } {
  const exp = Math.floor(now / 1000) + CASE_PREVIEW_TTL_DAYS * 24 * 60 * 60;
  const body = `${caseId}-${exp.toString(36)}`;
  return { token: `${body}-${signature(body)}`, expiresAt: new Date(exp * 1000) };
}

/** 正しく、期限内のトークンなら案件IDと期限。それ以外は null */
export function verifyCasePreviewToken(token: string, now: number = Date.now()): { caseId: string; expiresAt: Date } | null {
  const m = TOKEN_PATTERN.exec(token);
  if (!m) return null;
  const [, caseId, exp36, sig] = m;
  const expected = Buffer.from(signature(`${caseId}-${exp36}`));
  const given = Buffer.from(sig);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  const expiresAt = new Date(parseInt(exp36, 36) * 1000);
  if (expiresAt.getTime() <= now) return null;
  return { caseId, expiresAt };
}
