import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1),
  // Project data (trackers, rankings, audits, AI runs…) lives in its own database. Unset: the same
  // server and credentials as DATABASE_URL, database name + "_data", created if missing.
  DATA_DATABASE_URL: z.string().min(1).optional(),
  API_PORT: z.coerce.number().default(4100),
  API_URL: z.string().url().default("http://localhost:4100"),
  APP_URL: z.string().url().default("http://localhost:3200"),
  WEB_URL: z.string().url().default("http://localhost:3101"),
  AUTH_SECRET: z
    .string()
    .min(32, "AUTH_SECRET must be at least 32 characters")
    .refine((v) => !/change-me/i.test(v), "AUTH_SECRET is still the example value. Set your own random string"),
  ENCRYPTION_KEY: z
    .string()
    .refine((v) => Buffer.from(v, "base64").length === 32, "ENCRYPTION_KEY must be 32 bytes, base64-encoded"),
  HYBRIDAPI_BASE_URL: z.string().url().default("https://api.hybridapi.com"),
  // Set to "false" to run the HTTP server without the background worker.
  RUN_WORKER: z.enum(["true", "false"]).default("true"),
  // Proxies in front of the API whose X-Forwarded-For is trusted for the client's address. 0 by
  // default: Next's /api rewrite passes on whatever X-Forwarded-For the visitor sent, so trusting
  // it would let anyone choose their own address.
  TRUST_PROXY_HOPS: z.coerce.number().int().min(0).max(5).default(0),
  // A header your edge proxy sets to the visitor's address and visitors cannot set themselves,
  // e.g. cf-connecting-ip behind Cloudflare or x-real-ip from nginx. Sign-in rate limits use it.
  CLIENT_IP_HEADER: z.string().regex(/^[a-z0-9-]+$/i).optional(),
  // "false": only the first account can be created, then sign-ups are closed.
  ALLOW_SIGN_UPS: z.enum(["true", "false"]).default("true"),
  // Optional: outgoing email, for password resets. An SMTP address such as
  // smtps://user:password@smtp.example.com:465, and the sender.
  SMTP_URL: z.string().regex(/^smtps?:\/\//, "SMTP_URL must start with smtp:// or smtps://").optional(),
  EMAIL_FROM: z.string().min(3).optional(),
  // Site audits per user: how many may run at once, and how many may start in a day.
  AUDIT_MAX_ACTIVE_PER_USER: z.coerce.number().int().min(1).max(100).default(3),
  AUDIT_MAX_PER_DAY: z.coerce.number().int().min(1).max(10000).default(30),
  // Page caps: project audits, and one-off audits from the Site Audit tool.
  AUDIT_MAX_PAGES: z.coerce.number().int().min(10).max(1_000_000).default(10_000),
  AUDIT_TOOL_MAX_PAGES: z.coerce.number().int().min(10).max(1_000_000).default(500),

  // Optional: free tools on the public website, run with the site's own HybridAPI key (services/public-tools.ts).
  // Unset: off. Spending stops at the monthly budget and, each day, at the daily one; each visitor
  // gets PUBLIC_TOOLS_PER_DAY runs a day.
  PUBLIC_TOOLS_HYBRIDAPI_KEY: z.string().min(10).optional(),
  PUBLIC_TOOLS_MONTHLY_USD: z.coerce.number().min(0).default(30),
  PUBLIC_TOOLS_DAILY_USD: z.coerce.number().min(0).default(2),
  PUBLIC_TOOLS_PER_DAY: z.coerce.number().int().min(1).max(1000).default(5),

  // Optional: Google Search Console. An OAuth client from Google Cloud with
  // ${APP_URL}/api/google/gsc/callback as the redirect URI.
  GOOGLE_CLIENT_ID: z.string().min(1).optional(),
  GOOGLE_CLIENT_SECRET: z.string().min(1).optional(),
  // Tests and development: send every Google request to this server instead.
  GOOGLE_API_BASE_URL: z.string().url().optional(),
  // IndexNow's shared endpoint, which passes submissions on to Bing, Yandex, Seznam, Naver and Yep.
  // Tests point it at a fake.
  INDEXNOW_ENDPOINT: z.string().url().default("https://api.indexnow.org/indexnow"),

  // Optional: product analytics with PostHog (lib/analytics.ts). Unset: nothing is sent.
  POSTHOG_KEY: z.string().optional(),
  POSTHOG_HOST: z.string().url().default("https://us.i.posthog.com"),

});

// HybridAPI was called YepAPI until December 2026. Installs set up before then use the old names.
const parsed = schema.safeParse({
  ...process.env,
  HYBRIDAPI_BASE_URL: process.env.HYBRIDAPI_BASE_URL || process.env.YEPAPI_BASE_URL,
  PUBLIC_TOOLS_HYBRIDAPI_KEY: process.env.PUBLIC_TOOLS_HYBRIDAPI_KEY || process.env.PUBLIC_TOOLS_YEPAPI_KEY,
  // docker-compose.yml passes it empty when there is no domain.
  CLIENT_IP_HEADER: process.env.CLIENT_IP_HEADER || undefined,
  ALLOW_SIGN_UPS: process.env.ALLOW_SIGN_UPS || undefined,
  SMTP_URL: process.env.SMTP_URL || undefined,
  EMAIL_FROM: process.env.EMAIL_FROM || undefined,
});
if (!parsed.success) {
  const lines = parsed.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`);
  console.error(`Invalid environment:\n${lines.join("\n")}\nSee .env.example.`);
  process.exit(1);
}

export const env = parsed.data;
