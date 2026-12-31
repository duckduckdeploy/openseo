import Link from 'next/link';
import { ArrowRight } from 'lucide-react';
import type { GlossaryTool } from '@/content/glossary/tool';
import { SIGN_UP_URL } from '@/lib/site';
import { ButtonLink } from './button';
import { RichText } from './rich-text';
import { ScreenImage, WindowFrame } from './screenshot';

/** The tool that puts a glossary term to work: what it does, a screenshot of it and a way in. */
export function GlossaryCta({ tool }: { tool: GlossaryTool }) {
  return (
    <aside aria-labelledby="openseo-title" className="mt-14 overflow-hidden rounded-xl border border-accent-line bg-accent-soft">
      <div className="p-6 sm:p-8">
        <h2 id="openseo-title" className="text-heading text-balance">
          {tool.title}
        </h2>
        <p className="mt-3 leading-relaxed text-muted">
          <RichText text={tool.body} />
        </p>
        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <ButtonLink href={tool.href}>
            {tool.label}
            <ArrowRight className="size-4" aria-hidden="true" />
          </ButtonLink>
          <ButtonLink href={SIGN_UP_URL} variant="secondary">
            Get started
          </ButtonLink>
        </div>
      </div>
      <figure className="px-4 pb-5 sm:px-8 sm:pb-8">
        <Link href={tool.href} tabIndex={-1} aria-hidden="true" className="block">
          <WindowFrame>
            <ScreenImage name={tool.shot} alt="" thumbnail />
          </WindowFrame>
        </Link>
        <figcaption className="mt-3 text-sm text-muted">
          {tool.alt}.{tool.sample ? ' Example data.' : ''}
        </figcaption>
      </figure>
    </aside>
  );
}
