import Fastify from "fastify";
import { dataPool, pool } from "../db";
import { flushAnalytics } from "../lib/analytics";
import { CRAWL_JOBS, startWorker, stopWorker } from "./queue";

// The process startCrawlProcess (crawl-process.ts) runs: only the jobs that read other people's pages.
const { log } = Fastify({ logger: { level: "info" } });

// Sent from the same thread the parsers run on, so a hang shows as silence.
const alive = setInterval(() => process.send?.("alive"), 5_000);
await startWorker(log, CRAWL_JOBS);

let closing = false;
async function shutdown() {
  if (closing) return;
  closing = true;
  clearInterval(alive);
  await stopWorker();
  await flushAnalytics();
  await Promise.all([pool.end(), dataPool.end()]);
  process.exit(0);
}
process.on("SIGINT", shutdown);
process.on("SIGTERM", shutdown);
// The API is gone.
process.on("disconnect", shutdown);
