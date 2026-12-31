import { POSTHOG_ASSETS, POSTHOG_HOST } from "@/lib/posthog-hosts";

/**
 * Passes PostHog's requests on through this origin, so blockers of third-party hosts do not drop them
 * (lib/analytics.ts). The browser adds this origin's cookies to them, the sign-in session among them:
 * only the headers listed here go out, never the cookies.
 */
const REQUEST_HEADERS = ["accept", "accept-language", "content-type", "content-encoding", "origin", "access-control-request-method", "access-control-request-headers", "user-agent", "x-forwarded-for", "cf-connecting-ip"];
const RESPONSE_HEADERS = ["content-type", "cache-control", "etag", "last-modified", "vary", "retry-after"];
const MAX_BODY = 20 * 1024 * 1024;

export const dynamic = "force-dynamic";

async function forward(request: Request): Promise<Response> {
  const { pathname, search } = new URL(request.url);
  const path = pathname.replace(/^\/ingest/, "");
  const host = /^\/(?:static|array)\//.test(path) ? POSTHOG_ASSETS : POSTHOG_HOST;
  const headers = new Headers();
  for (const name of REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers.set(name === "cf-connecting-ip" ? "x-forwarded-for" : name, value);
  }
  if (Number(request.headers.get("content-length") ?? 0) > MAX_BODY) return new Response(null, { status: 413 });
  const body = request.method === "GET" || request.method === "HEAD" || request.method === "OPTIONS" ? undefined : await request.arrayBuffer();
  let answer: Response;
  try {
    answer = await fetch(`${host}${path}${search}`, { method: request.method, headers, body, redirect: "manual", cache: "no-store", signal: AbortSignal.timeout(30_000) });
  } catch {
    return new Response(null, { status: 502 });
  }
  const out = new Headers();
  answer.headers.forEach((value, name) => {
    if (RESPONSE_HEADERS.includes(name) || name.startsWith("access-control-")) out.set(name, value);
  });
  return new Response(answer.status === 204 || answer.status === 304 ? null : answer.body, { status: answer.status, headers: out });
}

export { forward as GET, forward as HEAD, forward as OPTIONS, forward as POST };
