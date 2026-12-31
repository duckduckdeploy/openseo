import { ISSUE_TYPES } from '@openseo/crawler/catalog';

/** Number of checks the site audit crawler runs, read from its catalog so the copy cannot drift. */
export const AUDIT_CHECKS = ISSUE_TYPES.length;
/** Pages one project audit may crawl: the default of AUDIT_MAX_PAGES (apps/api/src/env.ts). */
export const AUDIT_PAGES = '10,000';
