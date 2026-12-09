import { runDeemedApprovals } from "./outcome.js";
import { runPaymentWaitingNotices } from "./payments.js";
import { runProgressChecks } from "./progress.js";

const INTERVAL_MS = 10 * 60 * 1000;

let running = false;

/** 自動処理を1回まとめて実行する(みなし承認・進捗確認の通知・入金待ちの通知) */
export async function runScheduledJobs(now: Date = new Date(), log: (msg: string) => void = console.log): Promise<void> {
  if (running) return;
  running = true;
  try {
    const deemed = await runDeemedApprovals(now);
    if (deemed > 0) log(`[scheduler] ${deemed}件をみなし承認にしました`);
    const checks = await runProgressChecks(now);
    if (checks.sent > 0 || checks.stopped > 0) log(`[scheduler] 進捗確認 ${checks.sent}件を送信、${checks.stopped}件を長期未確定に`);
    const waiting = await runPaymentWaitingNotices(now);
    if (waiting > 0) log(`[scheduler] 入金待ち ${waiting}件をパートナーに通知`);
  } catch (err) {
    console.error("[scheduler] 自動処理に失敗しました:", err);
  } finally {
    running = false;
  }
}

/** APIの起動中、10分ごとに自動処理を実行する(起動直後にも1回)。SCHEDULER_DISABLED=true(テスト用)なら動かさない */
export function startScheduler(): void {
  if (process.env.SCHEDULER_DISABLED === "true") return;
  setTimeout(() => void runScheduledJobs(), 5_000).unref();
  setInterval(() => void runScheduledJobs(), INTERVAL_MS).unref();
}
