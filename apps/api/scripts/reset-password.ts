/**
 * Gives an account a new random password, signs it out everywhere and ends its API keys and connected apps, for installs without email.
 * Run it on the server:
 *
 *   docker compose exec api node_modules/.bin/tsx scripts/reset-password.ts you@example.com
 *   pnpm --filter @openseo/api reset-password you@example.com      # from source
 */
import { randomBytes } from "node:crypto";
import { dataPool, pool } from "../src/db";
import { setPassword } from "../src/lib/auth";

const email = process.argv[2]?.trim();
if (!email) {
  console.error("Usage: reset-password <email>");
  process.exit(1);
}
const password = randomBytes(12).toString("base64url");
const found = await setPassword(email, password);
if (found) console.log(`New password for ${email}: ${password}\nSign in with it, then change it in Settings and usage.`);
else console.error(`No account uses ${email}`);
await Promise.all([pool.end(), dataPool.end()]);
process.exit(found ? 0 : 1);
