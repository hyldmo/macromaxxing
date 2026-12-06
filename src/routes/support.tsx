import type { FC } from 'react'
import { Link } from 'react-router'
import { DocPage, DocSection, SUPPORT_EMAIL } from '~/features/legal/DocPage'

const MCP_URL = 'https://macromaxxing.com/api/mcp'

const EXAMPLE_PROMPTS = [
	'Log two eggs and 150 g of Greek yogurt for breakfast today.',
	'How many hard sets did my chest get this week? Is that above MEV?',
	'Build a four-day push/pull/legs program and show me its muscle load.',
	'What did I bench last session, and what should I try today?',
	'Import this recipe and tell me the macros per portion: <recipe URL>'
]

const SupportPage: FC = () => (
	<DocPage title="Support">
		<p>
			Email{' '}
			<a href={`mailto:${SUPPORT_EMAIL}`} className="text-accent hover:underline">
				{SUPPORT_EMAIL}
			</a>{' '}
			for help, bug reports or data requests.
		</p>

		<DocSection heading="Connect an AI assistant">
			<p>
				Macromaxxing has an MCP server, so Claude, ChatGPT and other assistants can read and change your
				recipes, meal plans and training log. Add this URL as a connector in your assistant:
			</p>
			<pre className="overflow-x-auto rounded-md border border-edge bg-surface-1 p-2 font-mono text-ink text-xs">
				{MCP_URL}
			</pre>
			<ul className="space-y-1">
				<li>
					<strong>Claude:</strong> find Macromaxxing in the connector directory, or add a custom connector
					with the URL above. Then sign in with your Macromaxxing account.
				</li>
				<li>
					<strong>ChatGPT:</strong> find Macromaxxing in the plugin directory, or add the URL as a custom
					connector in developer mode. Then sign in with your Macromaxxing account.
				</li>
				<li>
					<strong>Claude Code, scripts and other clients:</strong> create a personal access token in{' '}
					<Link to="/settings" className="text-accent hover:underline">
						Settings
					</Link>{' '}
					under API Tokens. Send it as <code className="font-mono text-ink">Authorization: Bearer</code>.
				</li>
			</ul>
		</DocSection>

		<DocSection heading="What the assistant can do">
			<p>
				It can search, create, change and delete recipes, ingredients, meal plans, workout templates, programs
				and logged sessions. It can also read your training analytics. Muscle-load and progression charts show
				in the chat in assistants that support MCP Apps. Tools that delete data are marked as destructive, so
				your assistant can ask you first. The assistant sees only your own data and public content.
			</p>
			<p>Try prompts like these:</p>
			<ul className="space-y-1">
				{EXAMPLE_PROMPTS.map(prompt => (
					<li key={prompt} className="font-mono text-ink text-xs">
						{prompt}
					</li>
				))}
			</ul>
		</DocSection>

		<DocSection heading="Troubleshooting">
			<ul className="space-y-1">
				<li>
					<strong>Sign-in fails or tools say "Not authenticated".</strong> Remove the connector, add it again
					and sign in.
				</li>
				<li>
					<strong>Calorie or macro targets look wrong.</strong> Check your body profile and nutrition goal in{' '}
					<Link to="/settings" className="text-accent hover:underline">
						Settings
					</Link>
					.
				</li>
				<li>
					<strong>Bodyweight exercises fail to log.</strong> Add your weight to your body profile.
				</li>
				<li>
					<strong>AI lookups or recipe imports fail.</strong> Add an AI provider and key in Settings.
				</li>
			</ul>
		</DocSection>

		<DocSection heading="Disconnect">
			<p>
				Remove the connector in your assistant. Delete personal access tokens in Settings under API Tokens. To
				delete your account and all its data, email {SUPPORT_EMAIL}.
			</p>
		</DocSection>
	</DocPage>
)

export default SupportPage
