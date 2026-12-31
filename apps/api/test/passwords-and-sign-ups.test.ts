import { describe, expect, it, vi } from "vitest";

vi.hoisted(() => {
  Object.assign(process.env, { ALLOW_SIGN_UPS: "false", SMTP_URL: "smtp://127.0.0.1:1", EMAIL_FROM: "OpenSEO <openseo@example.test>" });
});
const sent = vi.hoisted(() => [] as { to: string; text: string }[]);
vi.mock("nodemailer", () => ({ createTransport: () => ({ sendMail: async (message: { to: string; text: string }) => void sent.push(message) }) }));

const { APP_ORIGIN, client, getApp, signUp } = await import("./client");
const { ensurePublicToolsAccount } = await import("../src/services/public-tools");
const { setPassword } = await import("../src/lib/auth");

const post = async (path: string, payload: object, cookie?: string) =>
  (await getApp()).inject({ method: "POST", url: `/api/auth/${path}`, headers: { origin: APP_ORIGIN, ...(cookie ? { cookie } : {}) }, payload });

describe("an install with sign-ups closed", () => {
  it("lets the first person in, and resets and changes their password", async () => {
    await ensurePublicToolsAccount();
    const anyone = client({});
    expect(await anyone.ok("GET", "/auth-options")).toEqual({ signUps: true, passwordReset: true });
    const owner = await signUp("Owner");
    expect(await anyone.ok("GET", "/auth-options")).toEqual({ signUps: false, passwordReset: true });

    const refused = await post("sign-up/email", { name: "Stranger", email: "stranger@example.test", password: "correct horse battery" });
    expect(refused.statusCode).toBe(403);
    expect((await post("sign-in/email", { email: "stranger@example.test", password: "correct horse battery" })).statusCode).toBe(401);

    // The answer does not say whether the account exists; only a real one gets an email.
    const unknown = await post("request-password-reset", { email: "stranger@example.test" });
    const known = await post("request-password-reset", { email: owner.email });
    expect([unknown.statusCode, unknown.body]).toEqual([200, known.body]);
    expect(sent.map((message) => message.to)).toEqual([owner.email]);
    const link = new URL(sent[0]!.text.match(/https?:\S+/)![0]);
    expect(link.origin + link.pathname).toBe(`${APP_ORIGIN}/reset-password`);

    const token = link.searchParams.get("token");
    expect((await post("reset-password", { token, newPassword: "a second password" })).statusCode).toBe(200);
    // Used once, and it signed the owner out.
    expect((await post("reset-password", { token, newPassword: "a third password" })).statusCode).toBe(400);
    expect((await owner.api.get("/me")).status).toBe(401);
    expect((await post("sign-in/email", { email: owner.email, password: "correct horse battery" })).statusCode).toBe(401);

    const signedIn = await post("sign-in/email", { email: owner.email, password: "a second password" });
    expect(signedIn.statusCode).toBe(200);
    const cookie = [signedIn.headers["set-cookie"]].flat().map((value) => String(value).split(";")[0]).join("; ");
    expect((await post("change-password", { currentPassword: "wrong password", newPassword: "a fourth password", revokeOtherSessions: true }, cookie)).statusCode).toBe(400);
    expect((await post("change-password", { currentPassword: "a second password", newPassword: "a fourth password", revokeOtherSessions: true }, cookie)).statusCode).toBe(200);

    // scripts/reset-password.ts
    expect(await setPassword("nobody@example.test", "whatever password")).toBe(false);
    expect(await setPassword(owner.email.toUpperCase(), "set on the server")).toBe(true);
    expect((await post("sign-in/email", { email: owner.email, password: "set on the server" })).statusCode).toBe(200);
  });
});
