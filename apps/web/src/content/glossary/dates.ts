/**
 * When each term was published and last updated, as ISO dates. All 299 went live together, and every
 * page was updated together when sources were added. When you edit one term, add it to UPDATED; give a
 * new term its own line in both.
 */
const FIRST_PUBLISHED = '2026-10-18';
const ALL_UPDATED = '2026-12-31';

const PUBLISHED: Record<string, string> = {};
const UPDATED: Record<string, string> = {};

export const publishedOn = (slug: string) => PUBLISHED[slug] ?? FIRST_PUBLISHED;
export const updatedOn = (slug: string) => UPDATED[slug] ?? ALL_UPDATED;
