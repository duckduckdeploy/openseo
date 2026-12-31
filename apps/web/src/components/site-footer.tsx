import Link from 'next/link';
import { comparisons } from '@/content/compare';
import { docPages, docsIn } from '@/content/docs';
import { features } from '@/content/features';
import { tools } from '@/content/tools';
import { GITHUB_URL, NEWS_URL, SIGN_IN_URL, SIGN_UP_URL, SITE_NAME, SOCIAL_LINKS } from '@/lib/site';
import { BrandIcon } from './brand-icon';
import { Logo } from './logo';
import { ThemeSwitcher } from './theme-switcher';

const linkClass = 'text-[0.9375rem] text-muted transition-colors duration-150 hover:text-ink';

function FooterHeading({ children }: { children: string }) {
  return <h2 className="mb-5 text-sm font-semibold text-ink">{children}</h2>;
}

export function SiteFooter() {
  return (
    <footer className="band-night">
      <div className="container-page grid grid-cols-2 gap-x-8 gap-y-12 py-16 md:grid-cols-[1.6fr_1fr_1fr_1fr] md:py-20">
        <div className="col-span-2 max-w-xs md:col-span-1">
          <Logo />
          <p className="mt-5 text-[0.9375rem] leading-relaxed text-muted">
            An open-source SEO suite you can run yourself, read every line of, and hand to your AI agent.
          </p>
          <p className="mt-6 inline-flex items-center gap-2 rounded-full border border-line bg-bg px-3 py-1 text-xs text-muted">
            <span className="size-1.5 rounded-full bg-accent" aria-hidden="true" />
            Released, with active updates
          </p>
          <ul className="mt-6 flex gap-2.5">
            {SOCIAL_LINKS.map((link) => (
              <li key={link.label}>
                <a
                  href={link.url}
                  rel="noopener me"
                  aria-label={`${SITE_NAME} on ${link.label}`}
                  className="inline-flex size-11 items-center justify-center rounded-md border border-line text-muted transition-colors duration-150 hover:border-ink/40 hover:text-ink"
                >
                  <BrandIcon brand={link.brand} className="size-[1.125rem]" />
                </a>
              </li>
            ))}
          </ul>
        </div>

        <nav aria-label="SEO tools and features">
          <FooterHeading>SEO tools</FooterHeading>
          <ul className="space-y-3">
            {tools.map((tool) => (
              <li key={tool.slug}>
                <Link href={`/tools/${tool.slug}`} className={linkClass}>
                  {tool.h1}
                </Link>
              </li>
            ))}
          </ul>
          <h2 className="mt-9 mb-5 text-sm font-semibold text-ink">Features</h2>
          <ul className="space-y-3">
            {features.map((feature) => (
              <li key={feature.slug}>
                <Link href={`/features/${feature.slug}`} className={linkClass}>
                  {feature.name}
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        <nav aria-label="Docs">
          <FooterHeading>Docs</FooterHeading>
          <ul className="space-y-3">
            {[...docsIn('Start here'), ...docPages.filter((doc) => doc.slug === 'self-hosting' || doc.slug === 'mcp')].map((doc) => (
              <li key={doc.slug}>
                <Link href={`/docs/${doc.slug}`} className={linkClass}>
                  {doc.title}
                </Link>
              </li>
            ))}
            <li>
              <Link href="/docs" className={linkClass}>
                Tutorials and reference
              </Link>
            </li>
          </ul>
          <h2 className="mt-9 mb-5 text-sm font-semibold text-ink">Learn SEO</h2>
          <ul className="space-y-3">
            <li>
              <Link href="/glossary" className={linkClass}>
                SEO glossary
              </Link>
            </li>
            <li>
              <Link href="/glossary/white-vs-grey-vs-black-hat-seo" className={linkClass}>
                White vs black hat SEO
              </Link>
            </li>
            <li>
              <Link href="/glossary/black-hat-seo" className={linkClass}>
                Black hat SEO risks
              </Link>
            </li>
            <li>
              <a href={NEWS_URL} className={linkClass}>
                Google algorithm update tracker
              </a>
            </li>
          </ul>
        </nav>

        <nav aria-label="Project">
          <FooterHeading>Project</FooterHeading>
          <ul className="space-y-3">
            <li>
              <Link href="/why-openseo" className={linkClass}>
                Why OpenSEO
              </Link>
            </li>
            <li>
              <Link href="/open-source-seo-tools" className={linkClass}>
                Open-source SEO tools
              </Link>
            </li>
            <li>
              <Link href="/best-seo-mcp-servers" className={linkClass}>
                Best SEO MCP servers
              </Link>
            </li>
            <li>
              <Link href="/pricing" className={linkClass}>
                Pricing
              </Link>
            </li>
            {comparisons.map((c) => (
              <li key={c.slug}>
                <Link href={`/compare/${c.slug}`} className={linkClass}>
                  OpenSEO vs {c.name}
                </Link>
              </li>
            ))}
            <li>
              <a href={SIGN_UP_URL} className={linkClass}>
                Get started
              </a>
            </li>
            <li>
              <a href={SIGN_IN_URL} className={linkClass}>
                Sign in
              </a>
            </li>
            <li>
              <a href={GITHUB_URL} className={`${linkClass} inline-flex items-center gap-2`} rel="noopener">
                <BrandIcon brand="github" />
                GitHub
              </a>
            </li>
            <li>
              <Link href="/privacy" className={linkClass}>
                Privacy
              </Link>
            </li>
            <li>
              <Link href="/terms" className={linkClass}>
                Terms
              </Link>
            </li>
          </ul>
        </nav>
      </div>

      <div className="border-t border-line">
        <div className="container-page flex flex-col gap-4 py-6 text-sm text-faint md:flex-row md:items-center md:justify-between">
          <p>MIT licence. Open source and self-hostable.</p>
          <ThemeSwitcher />
          <p>Free to self-host. Your data stays where you put it.</p>
        </div>
      </div>
    </footer>
  );
}
