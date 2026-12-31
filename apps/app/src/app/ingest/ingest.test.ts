import { afterEach, expect, it, vi } from "vitest";
import { GET, POST } from "./[...path]/route";

const calls: { url: string; init: RequestInit }[] = [];
vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
  calls.push({ url, init });
  return new Response("{}", { headers: { "content-type": "application/json", "set-cookie": "x=1", "access-control-allow-origin": "https://openseo.gg" } });
});
afterEach(() => void (calls.length = 0));

const secret = { cookie: "__Secure-better-auth.session_token=SECRET", authorization: "Bearer SECRET" };

it("passes events on without the visitor's cookies", async () => {
  const res = await POST(new Request("https://app.example.com/ingest/i/v0/e/?ip=1", { method: "POST", body: "data", headers: { ...secret, "content-type": "text/plain", origin: "https://openseo.gg", "cf-connecting-ip": "192.0.2.1", "x-forwarded-for": "10.0.0.1" } }));
  expect(calls[0]?.url).toBe("https://us.i.posthog.com/i/v0/e/?ip=1");
  const sent = Object.fromEntries(new Headers(calls[0]?.init.headers));
  expect(sent).toEqual({ "content-type": "text/plain", origin: "https://openseo.gg", "x-forwarded-for": "192.0.2.1" });
  expect(new TextDecoder().decode(calls[0]?.init.body as ArrayBuffer)).toBe("data");
  expect([res.status, res.headers.get("access-control-allow-origin"), res.headers.get("set-cookie")]).toEqual([200, "https://openseo.gg", null]);
});

it("reads scripts from the assets host, and only ever from PostHog", async () => {
  await GET(new Request("https://app.example.com/ingest/static/array.js", { headers: secret }));
  await GET(new Request("https://app.example.com/ingest//evil.example/x"));
  expect(calls.map((c) => new URL(c.url).host)).toEqual(["us-assets.i.posthog.com", "us.i.posthog.com"]);
  expect(JSON.stringify(calls)).not.toContain("SECRET");
});
