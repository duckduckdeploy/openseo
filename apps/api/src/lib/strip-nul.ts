// Postgres rejects U+0000 in text and jsonb, and crawled pages and provider data contain it now and then.
const NUL = /\u0000/g;

/** The value with every NUL character removed, in keys and nested values too. */
export function withoutNul<T>(value: T): T {
  if (typeof value === "string") return value.replace(NUL, "") as T;
  if (Array.isArray(value)) return value.map(withoutNul) as T;
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key.replace(NUL, ""), withoutNul(inner)])) as T;
  }
  return value;
}
