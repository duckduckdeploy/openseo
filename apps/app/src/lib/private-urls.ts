/** Pages whose address holds a secret: nothing about them is measured. */
export const SECRET_PAGES = /^\/(?:reset-password|oauth)(?:\/|$)/;

/**
 * Takes the query and fragment out of every web address in an event. They hold what the user looked up
 * (which can come from Search Console) and one-time tokens. Campaign tags are separate properties.
 */
export function withoutQueries<T>(value: T): T {
  if (typeof value === "string") return (/^https?:\/\//i.test(value) ? value.replace(/[?#].*$/s, "") : value) as T;
  if (Array.isArray(value)) return value.map(withoutQueries) as T;
  if (value && typeof value === "object" && Object.getPrototypeOf(value) === Object.prototype)
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, withoutQueries(item)])) as T;
  return value;
}
