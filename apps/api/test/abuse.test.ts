import { createHash, randomUUID } from "node:crypto";
import { eq } from "drizzle-orm";
import { describe, expect, it, vi } from "vitest";
import { dataDb, db, schema } from "../src/db";
import { waitsForOthers } from "../src/services/audit";
import { APP_ORIGIN, client, getApp, readyUser, signUp } from "./client";
import { harness } from "./harness";

vi.hoisted(() => Object.assign(process.env, { PUBLIC_TOOLS_HYBRIDAPI_KEY: "yep_sk_test_0123456789" }));

describe("requests made to stop the server", () => {
  it("a free tool refuses a huge body at once, and a long run of commas quickly", async () => {
    const app = await getApp();
    const send = async (keyword: string) => {
      const started = performance.now();
      const res = await app.inject({ method: "POST", url: "/public/tools/keyword-ideas", payload: { keyword } });
      return { status: res.statusCode, ms: performance.now() - started };
    };
    const small = await send(`a${",".repeat(15_000)}a`);
    const large = await send(`a${",".repeat(900_000)}a`);
    expect([small.status, large.status]).toEqual([400, 413]);
    expect(Math.max(small.ms, large.ms)).toBeLessThan(500);
  });

  it("caps a project's notes and the number of projects", async () => {
    const { api, project, userId } = await readyUser();
    expect((await api.patch(`/projects/${project.id}`, { context: { goals: "more leads" } })).status).toBe(200);
    expect((await api.patch(`/projects/${project.id}`, { context: { x: "y".repeat(70_000) } })).status).toBe(400);
    await dataDb.insert(schema.projects).values(Array.from({ length: 199 }, (_, i) => ({ userId, name: `P${i}` })));
    expect((await api.post("/projects", { name: "One more" })).body.error?.code).toBe("project_limit");
  });

  it("asking for a page sync again and again queues it once", async () => {
    const { api, project } = await readyUser();
    harness.enqueued.length = 0;
    for (let i = 0; i < 5; i++) await api.ok("POST", `/projects/${project.id}/indexing/sync`);
    expect(harness.enqueued.filter((job) => job.name === "indexing.sync")).toHaveLength(1);
    // A finished sync sets the next one a day ahead: it may be asked for again.
    await dataDb.update(schema.indexingSettings).set({ nextSyncAt: new Date(Date.now() + 24 * 3_600_000) }).where(eq(schema.indexingSettings.projectId, project.id));
    await api.ok("POST", `/projects/${project.id}/indexing/sync`);
    expect(harness.enqueued.filter((job) => job.name === "indexing.sync")).toHaveLength(2);
  });

  it("one user's audits never take every slot", async () => {
    const [a, b] = [await readyUser(), await readyUser()];
    const add = async (user: typeof a, status: "queued" | "running") => {
      const [row] = await dataDb.insert(schema.audits).values({ userId: user.userId, projectId: user.project.id, startUrl: "https://acme.com/", maxPages: 10, status }).returning();
      return row!.id;
    };
    await add(a, "running");
    const second = await add(a, "queued");
    expect(await waitsForOthers(second)).toBe(false);
    await add(a, "running");
    expect(await waitsForOthers(second)).toBe(true);
    expect(await waitsForOthers(await add(b, "queued"))).toBe(false);
  });
});

it("a password reset ends API keys and connected apps", async () => {
  const { api, userId, email } = await signUp();
  const key = await api.ok("POST", "/api-keys", { name: "Left behind" });
  const byKey = client({ apiKey: key.key });
  expect((await byKey.get("/projects")).status).toBe(200);
  const hash = () => createHash("sha256").update(randomUUID()).digest("hex");
  const clientId = randomUUID();
  await db.insert(schema.oauthClients).values({ id: clientId, name: "App", redirectUris: ["https://a.example/cb"] } as never);
  const soon = new Date(Date.now() + 3_600_000);
  await db.insert(schema.oauthTokens).values({ clientId, userId, accessHash: hash(), refreshHash: hash(), scope: "mcp", accessExpiresAt: soon, refreshExpiresAt: soon });

  const token = randomUUID();
  await db.insert(schema.verification).values({ id: randomUUID(), identifier: `reset-password:${token}`, value: userId, expiresAt: soon });
  const reset = await (await getApp()).inject({ method: "POST", url: "/api/auth/reset-password", headers: { origin: APP_ORIGIN }, payload: { token, newPassword: "a brand new password" } });
  expect([reset.statusCode, reset.body]).toEqual([200, expect.any(String)]);
  expect((await byKey.get("/projects")).status).toBe(401);
  expect((await db.select().from(schema.oauthTokens).where(eq(schema.oauthTokens.userId, userId)))[0]?.revokedAt).toBeInstanceOf(Date);
  expect(email).toBeTruthy();
});
