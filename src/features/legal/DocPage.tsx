import type { FC, ReactNode } from 'react'
import { Link } from 'react-router'
import { useDocumentTitle } from '~/lib'

export const SUPPORT_EMAIL = 'support@macromaxxing.com'

export interface DocPageProps {
	title: string
	/** Shown as "Last updated"; omit for pages that are not versioned. */
	updated?: string
	children: ReactNode
}

export const DocPage: FC<DocPageProps> = ({ title, updated, children }) => {
	useDocumentTitle(title)
	return (
		<article className="mx-auto max-w-2xl space-y-6 py-4 text-ink-muted text-sm leading-relaxed">
			<header className="space-y-1">
				<h1 className="font-semibold text-ink text-xl">{title}</h1>
				{updated && <p className="text-ink-faint text-xs">Last updated {updated}</p>}
			</header>
			{children}
			<footer className="flex flex-wrap gap-4 border-edge border-t pt-4 text-ink-faint text-xs">
				<Link to="/privacy" className="hover:text-ink">
					Privacy
				</Link>
				<Link to="/terms" className="hover:text-ink">
					Terms
				</Link>
				<Link to="/support" className="hover:text-ink">
					Support
				</Link>
				<a href={`mailto:${SUPPORT_EMAIL}`} className="hover:text-ink">
					{SUPPORT_EMAIL}
				</a>
			</footer>
		</article>
	)
}

export interface DocSectionProps {
	heading: string
	children: ReactNode
}

export const DocSection: FC<DocSectionProps> = ({ heading, children }) => (
	<section className="space-y-2 [&_li]:ml-4 [&_li]:list-disc [&_strong]:text-ink">
		<h2 className="font-medium text-base text-ink">{heading}</h2>
		{children}
	</section>
)
