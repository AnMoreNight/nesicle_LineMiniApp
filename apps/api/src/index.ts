import { buildApp } from "./app.js";
import { env } from "./env.js";
import { startScheduler } from "./lib/scheduler.js";

buildApp()
  .then((app) => app.listen({ port: env.port, host: "0.0.0.0" }))
  .then(() => {
    console.log(`API listening on http://localhost:${env.port}`);
    // 自動処理: みなし承認(広告主向け利用規約 第7条第2項)・進捗確認の通知・入金待ちの通知
    startScheduler();
  })
  .catch((err) => {
    console.error(err);
    process.exit(1);
  });
