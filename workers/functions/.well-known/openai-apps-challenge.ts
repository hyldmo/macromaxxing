/** ChatGPT plugin domain verification: OpenAI fetches this path and expects the bare token from its submission portal. */
export const onRequest: PagesFunction<Env> = ({ env }) =>
	env.OPENAI_APPS_CHALLENGE
		? new Response(env.OPENAI_APPS_CHALLENGE, {
				headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' }
			})
		: new Response('Not found', { status: 404, headers: { 'Cache-Control': 'no-store' } })
