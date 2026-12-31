import Link from 'next/link';
import { Callout, DocTable, Ui } from '@/components/doc-blocks';
import { DocArticle } from '@/components/doc-page';
import { AUDIT_PAGES } from '@/content/audit-limits';
import { getDoc } from '@/content/docs';
import { pageMeta } from '@/lib/metadata';

const slug = 'costs-and-limits';
const doc = getDoc(slug);

export const metadata = pageMeta({ title: doc.seoTitle, description: doc.description, path: `/docs/${slug}` });

export default function CostsPage() {
  return (
    <DocArticle slug={slug}>
      <p>
        OpenSEO charges nothing. Every paid action is billed by HybridAPI to your own key at HybridAPI&apos;s price. This
        page explains how the prices are worked out, where to see what you spent, and the controls you have over
        spending. Prices are HybridAPI&apos;s at the time of writing; HybridAPI sets them.
      </p>

      <h2 id="price-kinds">How prices are worked out</h2>
      <DocTable
        caption="Kinds of price"
        head={['Kind', 'How it is billed', 'Examples']}
        rows={[
          ['Flat', 'A fixed price per call.', 'Domain overview totals $0.08, Lighthouse $0.05, Maps search $0.07, business profile $0.05'],
          ['Per results page', '$0.01 for every 10 search results fetched, or $0.03 when the search uses an operator (below).', 'Google results: top 20 is $0.02, top 100 is $0.10'],
          ['Per row', 'A base price plus a price per 100 rows returned, rounded up to the cent.', 'Keyword ideas: $0.03 + $0.03 per 100 keywords. Backlink lists: $0.05 + $0.01 per 100 rows'],
          ['Per token', 'AI models charge by the length of the question and answer, at least $0.01 per answer. Web search adds roughly a cent or more.', 'AI visibility, Prompt explorer, prompt suggestions'],
        ]}
      />
      <p>
        Per-row prices are billed on the rows that actually come back, so the price for the number you ask
        for is the most a lookup can cost. The app does not show prices on its pages: they are listed here,{' '}
        <Ui>Settings and usage</Ui> shows what each call cost, and agents and scripts can ask for a price with a dry run.
      </p>
      <p>
        A paid call is never retried automatically when retrying could bill you twice. OpenSEO retries it only when
        HybridAPI turned it away for sending too fast, or when the connection failed before the request left. After a
        timeout or a connection lost mid-call, the request may already have run and been billed, so the error is shown
        and you decide whether to try again. OpenSEO counts such a call toward your monthly limit at the most it is
        likely to have cost. HybridAPI does not bill server errors; those are shown to you as well. Free calls, such as the balance, are retried as usual.
      </p>

      <h3 id="operator-price">Searches with operators cost three times as much</h3>
      <p>
        Since 31 December 2026 HybridAPI charges $0.03 instead of $0.01 for every 10 Google results when the search uses{' '}
        <code>site:</code>, <code>inurl:</code>, <code>intitle:</code>, <code>intext:</code>, <code>allinurl:</code>,{' '}
        <code>allintitle:</code> or <code>filetype:</code>. This covers live results, AI Overview checks and tracked
        keywords. Leaving a site out with <code>-site:</code>, quotes, <code>before:</code> and <code>after:</code> do not
        raise the price. To see where your site ranks, track the keyword on its own.
      </p>

      <h3 id="rank-price">Rank checks: top 20, 50 or 100</h3>
      <p>
        Each tracker reads the top 20, 50 or 100 Google results per check, at $0.01 for every 10: $0.02, $0.05 or
        $0.10 per keyword and device. Top 100, the default, records your position wherever it is and the full field of
        competitors; top 20 covers the first two pages for a fifth of the price. SERP features count toward the depth.
        Desktop and mobile are separate checks. A run costs <code>keywords × devices × price per check</code>:
        1,000 keywords on both devices at the top 100 come to $200.
      </p>

      <h3 id="ai-price">AI answers have no fixed price</h3>
      <p>
        Because models charge by length, an AI visibility run has a minimum ($0.01 per answer) and, once every selected
        model has answered before, an expected cost based on what its answers cost you. Agents and scripts get both. Web search is on by default
        because it is needed for citations.
      </p>

      <h2 id="caching">When results are free</h2>
      <p>
        Results are kept for your account. Repeating the same request within its cache time costs nothing, and the
        next search loads at once. To pay for fresh data, use <Ui>Refresh</Ui>. Every paid call is listed with its cost in
        <Ui>Settings and usage</Ui>.
      </p>
      <DocTable
        caption="How long results are reused"
        head={['Lookup', 'Reused for']}
        mono={[1]}
        rows={[
          ['Keyword ideas, keyword metrics, organic and SERP competitors, keyword gap', '7 days'],
          ['Domain overview, top keywords, top pages, all backlink reports, autocomplete, trends, Maps search, business profile', '1 day'],
          ['Reviews', '6 hours'],
          ['Google results, on-page check, Lighthouse', '1 hour'],
          ['Prompt explorer', 'never'],
        ]}
      />
      <p>
        Rank checks, AI visibility runs and geo-grids are not cached: each run fetches fresh data, which is the point of
        tracking. A plain site audit is free whatever you do.
      </p>

      <h2 id="controls">Controls that stop spending</h2>
      <h3 id="budget">Monthly spending limit</h3>
      <p>
        Under <Ui>Settings and usage</Ui> you can set a monthly limit in dollars. Before every paid call, OpenSEO adds up
        what your account has spent this calendar month (UTC) and refuses the call once the limit is reached, with the
        error <code>budget_reached</code>. This covers the dashboard, the REST API, agents and scheduled runs, and it
        stops a long run part way instead of only checking when it starts.
      </p>
      <p>
        Free actions keep working when the limit is reached: cached results, price checks, your saved data and the
        HybridAPI balance. Calls already in flight when the limit is crossed still complete, so a month can end a few cents
        over.
      </p>

      <h3 id="ceilings">Per-call ceilings</h3>
      <p>
        Agents and scripts can pass a ceiling with each paid call: <code>max_cost_usd</code> on MCP tools,{' '}
        <code>?maxCostUsd=</code> on REST lookups and <code>maxCostUsd</code> when starting an AI visibility run. A call
        whose worst-case price is above the ceiling is refused before anything is spent, with{' '}
        <code>cost_ceiling_exceeded</code>.
      </p>
      <p>
        AI answers have no worst case, so for them the ceiling works while the call runs: models are asked one at a
        time, each answer reserves its expected cost, and the run stops before an answer that would likely cross the
        ceiling. Since an answer&apos;s price is only known afterwards, the total can end above the ceiling by up to the
        cost of one answer. A run stopped this way is marked cancelled and is left out of your trend.
      </p>

      <h3 id="confirm">Confirmations in the app</h3>
      <p>
        Background runs that spend (rank checks, AI visibility, rendered audits and geo-grids) ask you to confirm
        first, with the number of checks, answers or searches they will make. Creating trackers, adding keywords or prompts, and saving settings never spend.
      </p>

      <h2 id="limits">Limits</h2>
      <DocTable
        caption="Limits"
        head={['What', 'Limit']}
        mono={[1]}
        rows={[
          ['Keywords per rank tracker', '1,000'],
          ['Rank check depth', 'top 20, 50 or 100'],
          ['AI prompts per project', '200'],
          ['AI models per project', '20'],
          ['Competitors per project (AI visibility)', '20'],
          ['Models in one Prompt explorer question', '8'],
          ['Pages per site audit', AUDIT_PAGES],
          ['Pages per rendered audit', '500'],
          ['Keywords per metrics lookup', '700 (100 for city-level volume)'],
          ['Keywords per SERP-competitor lookup', '200'],
          ['Domains per link intersect', '2 to 20'],
          ['Geo-grid size', '3×3, 5×5, 7×7 or 9×9 in a project; up to 7×7 in the local rank checker'],
          ['Saved keywords added at once', '1,000'],
        ]}
      />

      <Callout tone="cost" title="Where the money goes">
        <p>
          Straight to HybridAPI. OpenSEO never takes a payment and cannot top up your balance. New HybridAPI accounts start
          with $5 in free credits; see <Link href="/pricing">Pricing</Link> for what that covers.
        </p>
      </Callout>
    </DocArticle>
  );
}
