import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { APIError } from "better-auth/api";
import { and, eq, isNull, ne } from "drizzle-orm";
import { db, schema } from "../db";
import { env } from "../env";
import { identify, track } from "./analytics";
import { canSendMail, sendMail } from "./mail";

/** The website's built-in account for free tools (services/public-tools.ts): not a person. */
const PUBLIC_USER_ID = "public-tools";

/** Whether an account can be created now. With sign-ups closed, only the very first one can. */
export async function signUpsOpen(): Promise<boolean> {
  if (env.ALLOW_SIGN_UPS === "true") return true;
  const [someone] = await db.select({ id: schema.user.id }).from(schema.user).where(ne(schema.user.id, PUBLIC_USER_ID)).limit(1);
  return !someone;
}

/**
 * Ends what a reset password would not: API keys and connected apps. Whoever had the old password, or
 * signed up with someone else's address first, could have made some.
 */
async function endApiAccess(userId: string): Promise<void> {
  await db.transaction(async (tx) => {
    await tx.delete(schema.apiKeys).where(eq(schema.apiKeys.userId, userId));
    await tx.delete(schema.oauthCodes).where(eq(schema.oauthCodes.userId, userId));
    await tx.update(schema.oauthTokens).set({ revokedAt: new Date() }).where(and(eq(schema.oauthTokens.userId, userId), isNull(schema.oauthTokens.revokedAt)));
  });
}

// The app proxies /api/* to this server, so auth cookies are first-party to APP_URL.
export const auth = betterAuth({
  baseURL: env.APP_URL,
  basePath: "/api/auth",
  secret: env.AUTH_SECRET,
  trustedOrigins: [env.APP_URL],
  database: drizzleAdapter(db, {
    provider: "pg",
    schema: {
      user: schema.user,
      session: schema.session,
      account: schema.account,
      verification: schema.verification,
    },
  }),
  emailAndPassword: {
    enabled: true,
    minPasswordLength: 8,
    revokeSessionsOnPasswordReset: true,
    onPasswordReset: async ({ user }: { user: { id: string } }) => endApiAccess(user.id),
    ...(canSendMail
      ? {
          sendResetPassword: async ({ user, token }: { user: { email: string }; token: string }) => {
            const link = `${env.APP_URL.replace(/\/+$/, "")}/reset-password?token=${encodeURIComponent(token)}`;
            // Not awaited: a slower answer for addresses that have an account would give them away.
            void sendMail({
              to: user.email,
              subject: "Reset your OpenSEO password",
              text: `Choose a new password for OpenSEO:\n\n${link}\n\nThe link works for one hour. If you did not ask for it, ignore this email: your password stays the same.\n`,
            }).catch((error: unknown) => console.error("Could not send a password reset email:", error instanceof Error ? error.message : error));
          },
        }
      : {}),
  },
  session: { expiresIn: 60 * 60 * 24 * 30, updateAge: 60 * 60 * 24 },
  // Sign-ups and sign-ins for product analytics (lib/analytics.ts); nothing is sent without POSTHOG_KEY.
  databaseHooks: {
    user: {
      create: {
        before: async () => {
          if (!(await signUpsOpen())) throw new APIError("FORBIDDEN", { code: "SIGN_UPS_CLOSED", message: "Sign-ups are closed on this install." });
        },
        after: async (user) => {
          identify(user.id, { email: user.email, name: user.name, signed_up_at: user.createdAt.toISOString() });
          track(user.id, "user_signed_up", { method: "email" });
        },
      },
    },
    session: {
      create: {
        after: async (session) => track(session.userId, "user_signed_in"),
      },
    },
  },
  // Sign-in rate limits key on the visitor's address. Behind an edge proxy that is the header it
  // sets (CLIENT_IP_HEADER). Without one better-auth reads X-Forwarded-For, which a visitor who
  // reaches the app directly can write themselves, so an install open to others needs a proxy.
  ...(env.CLIENT_IP_HEADER ? { advanced: { ipAddress: { ipAddressHeaders: [env.CLIENT_IP_HEADER.toLowerCase()] } } } : {}),
});

/** Sets an account's password, signs it out everywhere and ends its API keys and connected apps. False when no account has the address. */
export async function setPassword(email: string, password: string): Promise<boolean> {
  const context = await auth.$context;
  const found = await context.internalAdapter.findUserByEmail(email.toLowerCase());
  if (!found) return false;
  await context.internalAdapter.updatePassword(found.user.id, await context.password.hash(password));
  await context.internalAdapter.deleteUserSessions(found.user.id);
  await endApiAccess(found.user.id);
  return true;
}
