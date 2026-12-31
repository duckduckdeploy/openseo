import type { Metadata } from 'next';
import { SITE_NAME, X_URL } from './site';

interface PageMetaInput {
  title: string;
  description: string;
  /** Path beginning with "/". Resolved against metadataBase. */
  path: string;
  /** Use the title as-is instead of applying the "%s · OpenSEO" template. */
  absoluteTitle?: boolean;
  noIndex?: boolean;
  /** Ask search engines not to follow the page's links either. */
  noFollow?: boolean;
  /** A glossary slug whose illustration goes on the social image. */
  ogIllustration?: string;
  /** Set on pages with an author: marks them as articles. Dates are ISO. */
  article?: { author: string; published: string; updated: string };
  /** Text for the social image when the title tag is not the best headline. */
  ogTitle?: string;
}

/** The section label on a page's social image, from its path. */
function sectionOf(path: string): string {
  const first = path.split('/')[1] ?? '';
  return (
    {
      tools: 'SEO tools',
      features: 'Features',
      glossary: 'SEO glossary',
      docs: path.startsWith('/docs/tutorials') ? 'Tutorial' : 'Docs',
      compare: 'Comparison',
      pricing: 'Pricing',
    }[first] ?? ''
  );
}

/** Every page gets its own social image, drawn by /og from its title and section. */
export function ogImageUrl(title: string, path: string, illustration?: string): string {
  const params = new URLSearchParams({ t: title.replace(/\s+·\s+OpenSEO$/, '') });
  const section = sectionOf(path);
  if (section) params.set('s', section);
  if (illustration) params.set('img', illustration);
  return `/og?${params.toString()}`;
}

/** Per-page metadata: title, description, canonical, Open Graph and Twitter tags. */
export function pageMeta({ title, description, path, absoluteTitle, noIndex, noFollow, ogIllustration, ogTitle, article }: PageMetaInput): Metadata {
  const socialTitle = absoluteTitle ? title : `${title} · ${SITE_NAME}`;
  const images = [{ url: ogImageUrl(ogTitle ?? title, path, ogIllustration), width: 1200, height: 630, alt: ogTitle ?? title }];

  return {
    title: absoluteTitle ? { absolute: title } : title,
    description,
    // English only for now: each page is its own en and x-default alternate. Translations add languages here.
    alternates: { canonical: path, languages: { en: path, 'x-default': path } },
    robots: noIndex || noFollow ? { index: !noIndex, follow: !noFollow } : undefined,
    authors: article ? [{ name: article.author }] : undefined,
    openGraph: {
      ...(article ? { type: 'article' as const, authors: [article.author], publishedTime: article.published, modifiedTime: article.updated } : { type: 'website' as const }),
      siteName: SITE_NAME,
      locale: 'en',
      title: socialTitle,
      description,
      url: path,
      images,
    },
    twitter: {
      card: 'summary_large_image',
      site: X_URL.replace('https://x.com/', '@'),
      title: socialTitle,
      description,
      images: images.map((image) => image.url),
    },
  };
}
