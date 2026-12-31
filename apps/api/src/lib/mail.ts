import { createTransport, type Transporter } from "nodemailer";
import { env } from "../env";

let transport: Transporter | null = null;

/** Whether this install can send email (SMTP_URL and EMAIL_FROM are set). */
export const canSendMail = Boolean(env.SMTP_URL && env.EMAIL_FROM);

export async function sendMail(message: { to: string; subject: string; text: string }): Promise<void> {
  if (!env.SMTP_URL || !env.EMAIL_FROM) throw new Error("Email is not set up: set SMTP_URL and EMAIL_FROM");
  transport ??= createTransport(env.SMTP_URL);
  await transport.sendMail({ from: env.EMAIL_FROM, ...message });
}
