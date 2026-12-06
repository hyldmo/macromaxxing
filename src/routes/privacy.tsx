import type { FC } from 'react'
import { DocPage, DocSection, SUPPORT_EMAIL } from '~/features/legal/DocPage'

const PrivacyPage: FC = () => (
	<DocPage title="Privacy policy" updated="5 December 2026">
		<p>
			Macromaxxing is a recipe, meal-plan and training log at macromaxxing.com. This page tells you what data we
			keep, why we keep it and who else gets it. Questions go to{' '}
			<a href={`mailto:${SUPPORT_EMAIL}`} className="text-accent hover:underline">
				{SUPPORT_EMAIL}
			</a>
			.
		</p>

		<DocSection heading="What we collect">
			<ul className="space-y-1">
				<li>
					<strong>Account data.</strong> Your email address, name and profile picture. They come from Google
					or GitHub when you sign in through our sign-in provider, Clerk.
				</li>
				<li>
					<strong>What you add.</strong> Recipes, ingredients, recipe images, meal plans, workouts, programs,
					logged sets, notes and training locations.
				</li>
				<li>
					<strong>Body profile, if you enter it.</strong> Height, weight, age, sex, activity level and
					nutrition goal. This is health data. We use it only to calculate your calorie and macro targets and
					the load of bodyweight exercises. Clear the fields in Settings to remove it.
				</li>
				<li>
					<strong>AI provider key, if you add one.</strong> We store it encrypted with AES-GCM and use it only
					to call the provider you chose.
				</li>
				<li>
					<strong>Access tokens.</strong> For each personal access token we keep a hash, its name and when it
					was last used. We never keep the token itself.
				</li>
				<li>
					<strong>Push subscription, if you turn on rest alerts.</strong> The push address and keys your
					browser gives us.
				</li>
				<li>
					<strong>Technical data.</strong> Our host, Cloudflare, processes IP addresses and request logs to
					serve and protect the site. Clerk sets sign-in cookies. Your browser keeps app state, such as an
					active workout, in local storage. We use no analytics or advertising trackers.
				</li>
			</ul>
		</DocSection>

		<DocSection heading="How we use it">
			<p>
				We use your data only to run the features you use. That means storing and showing your data, calculating
				macros and training volume, sending the rest alerts you turn on and answering the AI assistants you
				connect. We do not sell your data. We do not use it for advertising. We do not train AI models on it.
			</p>
			<p>
				Under the GDPR, we process account data and your content to provide the service you signed up for. We
				process your body profile with your consent, which you give when you enter it. We keep security logs
				because we have a legitimate interest in keeping the service safe.
			</p>
		</DocSection>

		<DocSection heading="Who else gets it">
			<ul className="space-y-1">
				<li>
					<strong>Cloudflare</strong> hosts the app, the database, image storage and job queues.
				</li>
				<li>
					<strong>Clerk</strong> handles sign-in and accounts.
				</li>
				<li>
					<strong>Your AI provider</strong> (Google Gemini, OpenAI or Anthropic) gets data only when you use
					an AI feature. This includes OpenAI through your ChatGPT plan if you connect it. We send only what
					the feature needs, such as ingredient names, recipe text or the text of a recipe page you link. The
					provider's own privacy policy applies.
				</li>
				<li>
					<strong>USDA FoodData Central</strong> gets the ingredient names you look up.
				</li>
				<li>
					<strong>Open Food Facts</strong> gets the barcode when you scan a product. Your browser sends it
					directly.
				</li>
				<li>
					<strong>Push services</strong> from Apple, Google or Mozilla deliver rest alerts. The alert is
					encrypted and has no workout data in it.
				</li>
				<li>
					<strong>AI assistants you connect</strong>, such as Claude or ChatGPT through our MCP server, read
					and change your data through the tools you allow. Their own privacy policies apply to what they
					keep.
				</li>
				<li>
					<strong>Everyone</strong> can see a recipe you mark as public. Ingredients go into one shared
					database, so every user can see an ingredient you add. They see its name, nutrition values and
					units, not your name or email.
				</li>
			</ul>
		</DocSection>

		<DocSection heading="How long we keep it">
			<p>
				We keep your data while your account exists. You can delete items in the app at any time. To delete your
				account and all its data, email {SUPPORT_EMAIL}. We delete it within 30 days. Database backups can hold
				deleted data for up to 30 more days.
			</p>
		</DocSection>

		<DocSection heading="Your rights">
			<p>
				You can ask for a copy of your data. You can also ask us to correct it, delete it or stop processing it.
				You can withdraw consent for your body profile when you want. Email {SUPPORT_EMAIL} and we will answer
				within 30 days. If you are not satisfied, you can complain to your data protection authority.
			</p>
		</DocSection>

		<DocSection heading="Security">
			<p>
				All traffic uses HTTPS. AI provider keys are encrypted. Access tokens are stored only as hashes. Each
				account can change only its own data. Other users see only public recipes and the shared ingredient
				database.
			</p>
		</DocSection>

		<DocSection heading="Children">
			<p>Macromaxxing is not for children under 13. We do not knowingly collect data from them.</p>
		</DocSection>

		<DocSection heading="Changes">
			<p>When this policy changes, we update this page and the date at the top.</p>
		</DocSection>
	</DocPage>
)

export default PrivacyPage
