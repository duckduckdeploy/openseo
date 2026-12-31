import { describe, expect, it } from "vitest";
import { SECRET_PAGES, withoutQueries } from "./private-urls";

describe("what analytics may see", () => {
  it("drops queries and fragments from every address, however deep", () => {
    const event = { $current_url: "https://app.example.com/tools/serp?q=secret#x", $set_once: { $initial_referrer: "https://a.example/?token=1" }, list: ["https://b.example/p?q=1"], q: "what?" };
    expect(withoutQueries(event)).toEqual({ $current_url: "https://app.example.com/tools/serp", $set_once: { $initial_referrer: "https://a.example/" }, list: ["https://b.example/p"], q: "what?" });
  });

  it("leaves pages with a secret in the address alone", () => {
    for (const path of ["/reset-password", "/oauth/consent"]) expect(SECRET_PAGES.test(path)).toBe(true);
    for (const path of ["/", "/sign-in", "/tools/oauth"]) expect(SECRET_PAGES.test(path)).toBe(false);
  });
});
