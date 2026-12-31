import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";
import { startCrawlProcess } from "./crawl-process";

it("replaces a crawl process that hangs, while this one keeps working", async () => {
  const messages: string[] = [];
  const log = { info: () => {}, error: (_: unknown, message: string) => void messages.push(message) };
  const crawls = startCrawlProcess(log as never, { script: fileURLToPath(new URL("../../test/fixtures/hanging-worker.mjs", import.meta.url)), silentMs: 1_500, restartMs: 50 });
  const first = crawls.pid();
  const until = Date.now() + 10_000;
  while (crawls.pid() === first && Date.now() < until) await new Promise((resolve) => setTimeout(resolve, 50));
  expect(crawls.pid()).not.toBe(first);
  expect(messages).toEqual(["crawl process stopped answering; replacing it", "crawl process ended; starting another"]);
  await crawls.stop();
}, 20_000);
