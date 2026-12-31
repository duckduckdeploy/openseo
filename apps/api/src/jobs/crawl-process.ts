import { type ChildProcess, fork } from "node:child_process";
import { extname } from "node:path";
import { fileURLToPath } from "node:url";
import type { FastifyBaseLogger } from "fastify";

/**
 * Site audits and page syncs read pages other people wrote. They run in a process of their own with
 * its own memory limit, so a page that hangs or crashes a parser stops one audit and not the API. A
 * process that dies or stops answering is replaced; its audits carry on (services/resume.ts).
 */
const HEAP_MB = 1536;
/** Longest silence before the process is taken to hang. Reading one very large sitemap can take many seconds. */
const SILENT_MS = 120_000;
const RESTART_MS = 5_000;

export type CrawlProcess = { stop: () => Promise<void>; pid: () => number | undefined };

export function startCrawlProcess(
  log: Pick<FastifyBaseLogger, "info" | "error">,
  { script = fileURLToPath(new URL(`./crawl-worker${extname(import.meta.url)}`, import.meta.url)), silentMs = SILENT_MS, restartMs = RESTART_MS, heapMb = HEAP_MB } = {},
): CrawlProcess {
  let child: ChildProcess;
  let stopping = false;
  let restart: NodeJS.Timeout | undefined;

  const start = () => {
    let heard = Date.now();
    const started = fork(script, { execArgv: [...process.execArgv, `--max-old-space-size=${heapMb}`] });
    child = started;
    started.on("message", () => (heard = Date.now()));
    started.on("error", (error) => log.error({ err: error }, "crawl process error"));
    const watch = setInterval(() => {
      if (Date.now() - heard < silentMs) return;
      log.error({ pid: started.pid }, "crawl process stopped answering; replacing it");
      started.kill("SIGKILL");
    }, Math.min(silentMs / 2, 10_000));
    watch.unref();
    started.once("exit", (code, signal) => {
      clearInterval(watch);
      if (stopping) return;
      log.error({ code, signal }, "crawl process ended; starting another");
      restart = setTimeout(start, restartMs);
    });
  };
  start();

  return {
    pid: () => child.pid,
    async stop() {
      stopping = true;
      clearTimeout(restart);
      if (child.exitCode !== null || child.signalCode !== null) return;
      const gone = new Promise<void>((resolve) => child.once("exit", () => resolve()));
      child.kill("SIGTERM");
      const force = setTimeout(() => child.kill("SIGKILL"), 25_000);
      await gone;
      clearTimeout(force);
    },
  };
}
