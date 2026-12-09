import "dotenv/config";

function required(name: string, fallback?: string): string {
  const value = process.env[name] ?? fallback;
  if (value === undefined) {
    throw new Error(`Missing required env var: ${name}`);
  }
  return value;
}

export const env = {
  port: Number(process.env.API_PORT ?? 4000),
  databaseUrl: required("DATABASE_URL"),
  jwtSecret: required("JWT_SECRET", "dev-only-change-me-referrer-jwt-secret"),
  adminJwtSecret: required("ADMIN_JWT_SECRET", "dev-only-change-me-admin-jwt-secret"),
  allowDevLogin: process.env.ALLOW_DEV_LOGIN === "true",
  // LINEログインのIDトークンを受け付けるチャネルID。LINEミニアプリは内部チャネル(本番用・審査用・開発用)ごとに
  // チャネルIDが異なるため、カンマ区切りで複数指定できる(例: "2012395295,2012395294,2012395293")。
  lineLoginChannelIds: (process.env.LINE_LOGIN_CHANNEL_ID ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  // LINE Messaging API (LINEログインとは別チャネル。ステータス変更のプッシュ通知用)。
  // 未設定の間は notifyReferrer が黙ってno-opする — クライアントがチャネルを用意し次第、
  // 環境変数を設定するだけで動き出す。
  lineMessagingChannelAccessToken: process.env.LINE_MESSAGING_CHANNEL_ACCESS_TOKEN ?? "",
  // Amazon SES による申込者向けメール。MAIL_FROM が未設定の間は送信せずログ出力のみ。
  // 認証情報は AWS SDK の標準どおり AWS_ACCESS_KEY_ID / AWS_SECRET_ACCESS_KEY から読む。
  mailFrom: process.env.MAIL_FROM ?? "",
  // ローカルの動作確認用: MAIL_FROM が未設定でも、メールを「送れた」ものとして扱う(ログに出すだけ)。本番では無効。
  mailDevSink: process.env.MAIL_DEV_SINK === "true",
  // デジタルギフトでの支払に対応するか。初期リリースは銀行振込のみ(false)。提携先が決まったら true にする。
  digitalGiftEnabled: process.env.DIGITAL_GIFT_ENABLED === "true",
  awsRegion: process.env.AWS_REGION ?? "ap-northeast-1",
  publicLiffAppUrl: process.env.PUBLIC_LIFF_APP_URL ?? "http://localhost:3000",
  corsOrigins: (process.env.CORS_ORIGINS ?? "http://localhost:3000")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean),
  isProduction: process.env.NODE_ENV === "production",
  crossSiteCookies: process.env.COOKIE_CROSS_SITE === "true",
};
