import Image from 'next/image';
import type { Author } from '@/content/authors';

const longDate = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const profileLink = 'font-medium text-accent-text underline decoration-accent-line underline-offset-4 hover:decoration-accent';

function DateLine({ label, iso }: { label: string; iso: string }) {
  return (
    <span className="whitespace-nowrap">
      {label} <time dateTime={iso}>{longDate.format(new Date(iso))}</time>
    </span>
  );
}

/** Who wrote the page and when, under its title. */
export function Byline({ author, published, updated }: { author: Author; published: string; updated: string }) {
  return (
    <div className="mt-6 flex items-center gap-3.5 text-[0.9375rem] text-muted">
      <Image src={author.photo} alt="" width={44} height={44} className="size-11 rounded-full border border-line object-cover" />
      <div className="min-w-0">
        <p>
          By{' '}
          <a href="#author" className="font-semibold text-ink underline-offset-4 hover:underline">
            {author.name}
          </a>
        </p>
        <p className="mt-0.5 flex flex-wrap gap-x-4 text-sm">
          <DateLine label="Published" iso={published} />
          <DateLine label="Last updated" iso={updated} />
        </p>
      </div>
    </div>
  );
}

/** The author's photo, name and profiles, at the end of the page. */
export function AuthorBox({ author }: { author: Author }) {
  return (
    <section id="author" aria-labelledby="author-title" className="mt-16 flex scroll-mt-24 items-center gap-5 rounded-lg border border-line bg-surface p-6">
      <Image src={author.photo} alt={author.name} width={80} height={80} className="size-20 shrink-0 rounded-full border border-line object-cover" />
      <div>
        <p className="text-sm text-muted">Written by</p>
        <h2 id="author-title" className="text-heading mt-0.5">
          {author.name}
        </h2>
        <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5 text-[0.9375rem]">
          {author.profiles.map((profile) => (
            <li key={profile.url}>
              <a href={profile.url} rel="noopener" className={profileLink} aria-label={`${author.name} on ${profile.label}`}>
                {profile.label}
              </a>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
