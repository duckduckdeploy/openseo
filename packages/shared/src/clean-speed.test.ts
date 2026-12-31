import { expect, it } from "vitest";
import { cleanDomain, cleanKeyword, cleanQuery, cleanUrl, zDomain, zKeyword } from "./clean";

it("cleans any text in time that grows with its length, not its square", () => {
  for (const unit of [",", ".", " ", "(", "://", "@", ":1", "-", "\u200b"]) {
    const text = `a${unit.repeat(500_000)}a`;
    for (const clean of [cleanKeyword, cleanQuery, cleanDomain, cleanUrl]) {
      const started = performance.now();
      clean(text);
      expect(performance.now() - started, `${clean.name} ${unit}`).toBeLessThan(1_000);
    }
  }
});

it("refuses absurdly long values and cleans as before", () => {
  expect(zKeyword().safeParse(`a${",".repeat(50_000)}a`).success).toBe(false);
  expect(zDomain().safeParse(`a${".".repeat(50_000)}a`).success).toBe(false);
  expect([cleanKeyword("  «SEO» Tools ,;!\u00a0"), cleanKeyword("1. best shoes?!"), cleanDomain("https://Example.com..,;")]).toEqual(["«seo» tools", "best shoes", "example.com"]);
});
