import type { FC } from 'react'
import { Link } from 'react-router'
import { DocPage, DocSection, SUPPORT_EMAIL } from '~/features/legal/DocPage'

const TermsPage: FC = () => (
	<DocPage title="Terms of service" updated="5 December 2026">
		<p>
			These terms apply when you use Macromaxxing at macromaxxing.com, its app or its MCP server. If you use the
			service, you agree to them.
		</p>

		<DocSection heading="The service">
			<p>
				Macromaxxing helps you track recipes, meal plans and strength training. It is free. We can change, add
				or remove features at any time.
			</p>
		</DocSection>

		<DocSection heading="Not medical advice">
			<p>
				Calorie targets, macro targets, training volume, rest times, estimated one-rep maxes and AI answers are
				estimates for general wellness. They are not medical, nutrition or training advice. Talk to a doctor
				before you make large changes to your diet or training. This is especially important if you have a
				health condition, are pregnant or have had an eating disorder.
			</p>
		</DocSection>

		<DocSection heading="Your account">
			<p>
				Keep your sign-in and your access tokens safe. You are responsible for what happens through your
				account, including what AI assistants do with the tools you connect them to.
			</p>
		</DocSection>

		<DocSection heading="Your content">
			<p>
				What you add stays yours. You give us permission to store and process it so that the service works. When
				you make a recipe public, or add an ingredient to the shared database, other users can see and use it.
				Do not add content that you do not have the right to share.
			</p>
		</DocSection>

		<DocSection heading="AI features">
			<p>
				AI features use the provider and key you choose. That provider's terms and costs apply to you. AI output
				can be wrong, so check the numbers before you rely on them.
			</p>
		</DocSection>

		<DocSection heading="Acceptable use">
			<ul className="space-y-1">
				<li>Do not use the service for anything illegal.</li>
				<li>Do not try to get into other accounts or data that is not yours.</li>
				<li>Do not attack, overload or scrape the service.</li>
			</ul>
			<p>We can suspend accounts that break these rules.</p>
		</DocSection>

		<DocSection heading="No warranty">
			<p>
				We provide the service as it is, without warranties. As far as the law allows, we are not liable for
				indirect losses or lost data. Nothing in these terms limits rights that you have under the law.
			</p>
		</DocSection>

		<DocSection heading="Ending">
			<p>
				You can stop using the service at any time. To delete your account and data, email {SUPPORT_EMAIL}. Our{' '}
				<Link to="/privacy" className="text-accent hover:underline">
					privacy policy
				</Link>{' '}
				tells how we handle your data.
			</p>
		</DocSection>

		<DocSection heading="Changes">
			<p>When these terms change, we update this page and the date at the top.</p>
		</DocSection>
	</DocPage>
)

export default TermsPage
