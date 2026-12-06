import { type ChatGPTConnectResult, zChatGPTConnectResult } from '@macromaxxing/db'
import { useMutation } from '@tanstack/react-query'
import { type FC, useCallback, useEffect, useRef, useState } from 'react'
import { useSearchParams } from 'react-router'
import { z } from 'zod'
import { Button, LinkButton, Modal, Select, TRPCError } from '~/components/ui'
import { trpc } from '~/lib/trpc'

const RESULT_MESSAGES: Record<Exclude<ChatGPTConnectResult, 'connected'>, string> = {
	denied: 'You cancelled the ChatGPT sign-in.',
	expired: 'The ChatGPT sign-in ran out of time. Try again.',
	wrong_account: 'Another Macromaxxing account on this browser started that ChatGPT sign-in. Try again.',
	not_granted: 'ChatGPT signed you in, but you did not allow plan usage. Try again and allow it.',
	no_models: 'Your ChatGPT plan has no models that Macromaxxing can use.',
	failed: 'Macromaxxing could not connect to ChatGPT. Try again.'
}

const connectResponseSchema = z.object({ url: z.string() })
const completeResponseSchema = z.object({ result: zChatGPTConnectResult })
const errorResponseSchema = z.object({ error: z.string() })

/** The backend returns the authorization URL and sets the cookie that ties the round trip to this browser. */
async function startConnect(): Promise<void> {
	const res = await fetch('/api/chatgpt/connect', { method: 'POST', credentials: 'include' })
	const body: unknown = await res.json().catch(() => null)
	if (!res.ok) throw new Error(errorResponseSchema.safeParse(body).data?.error ?? `Connect failed (${res.status})`)
	window.location.assign(connectResponseSchema.parse(body).url)
}

/** The signed-in app finishes the connect, so the server stores the grant only for the user who started it. */
async function finishConnect(): Promise<ChatGPTConnectResult> {
	const res = await fetch('/api/chatgpt/complete', { method: 'POST', credentials: 'include' })
	const body: unknown = await res.json().catch(() => null)
	return completeResponseSchema.safeParse(body).data?.result ?? 'failed'
}

/** While the app finishes a connect, and then how it ended. */
export type ConnectReturn = ChatGPTConnectResult | 'finishing'

/**
 * Back from auth.openai.com, the callback sends the browser to `?chatgpt=finish`. This finishes the
 * connect once, strips the parameter, and holds the outcome until `clear` dismisses it.
 */
export function useConnectReturn(): { result: ConnectReturn | null; clear: () => void } {
	const utils = trpc.useUtils()
	const [searchParams, setSearchParams] = useSearchParams()
	const [result, setResult] = useState<ConnectReturn | null>(() =>
		searchParams.get('chatgpt') === 'finish' ? 'finishing' : null
	)
	const started = useRef(false)

	useEffect(() => {
		if (result !== 'finishing' || started.current) return
		started.current = true
		finishConnect()
			.catch((): ChatGPTConnectResult => 'failed')
			.then(outcome => {
				setResult(outcome)
				utils.settings.get.invalidate()
				utils.settings.chatgpt.invalidate()
			})
	}, [result, utils])

	useEffect(() => {
		if (!searchParams.has('chatgpt')) return
		setSearchParams(
			params => {
				params.delete('chatgpt')
				return params
			},
			{ replace: true }
		)
	}, [searchParams, setSearchParams])

	const clear = useCallback(() => setResult(null), [])
	return { result, clear }
}

export interface ChatGPTPlanPanelProps {
	/** The connect this page is finishing, or how it ended, from useConnectReturn. */
	result: ConnectReturn | null
	/** Dismisses the result for good, so switching tabs does not bring the welcome back. */
	onDismissResult: () => void
}

export const ChatGPTPlanPanel: FC<ChatGPTPlanPanelProps> = ({ result, onDismissResult }) => {
	const utils = trpc.useUtils()
	const chatgptQuery = trpc.settings.chatgpt.useQuery()
	const connection = chatgptQuery.data?.connection
	const modelsQuery = trpc.settings.chatgptModels.useQuery(undefined, { enabled: Boolean(connection) })
	const connect = useMutation({ mutationFn: startConnect })
	const setModel = trpc.settings.setChatGPTModel.useMutation({
		onSuccess: () => utils.settings.chatgpt.invalidate()
	})
	const disconnect = trpc.settings.disconnectChatGPT.useMutation({
		onSuccess: () => utils.settings.chatgpt.invalidate()
	})

	const usageUrl = chatgptQuery.data?.usageUrl
	const models = modelsQuery.data ?? (connection ? [connection.model] : [])

	return (
		<div className="space-y-3 rounded-md border border-edge p-3">
			<div className="flex items-center gap-2">
				<img src="/siwc/chatgpt-logo-white.svg" alt="" className="size-5" />
				<h3 className="font-medium text-ink text-sm">Use your ChatGPT plan</h3>
			</div>

			{result === 'finishing' && <p className="text-ink-muted text-sm">Finishing the ChatGPT sign-in...</p>}
			{result && result !== 'finishing' && result !== 'connected' && (
				<p className="text-destructive text-sm">{RESULT_MESSAGES[result]}</p>
			)}
			{disconnect.data?.revoked === false && (
				<p className="text-ink-muted text-sm">
					Disconnected here, but ChatGPT did not confirm it. You can remove Macromaxxing in your ChatGPT
					account settings.
				</p>
			)}

			{connection ? (
				<div className="space-y-3">
					<p className="text-ink-muted text-sm">
						Connected
						{connection.email && (
							<>
								{' '}
								as <span className="text-ink">{connection.email}</span>
							</>
						)}
						. Ingredient lookups and recipe imports run on your ChatGPT plan.
					</p>
					<label className="block space-y-1" htmlFor="chatgpt-model">
						<span className="text-ink-muted text-sm">Model</span>
						<Select
							id="chatgpt-model"
							value={connection.model}
							options={models.map(model => ({ label: model, value: model }))}
							onChange={model => setModel.mutate({ model })}
							disabled={setModel.isPending}
						/>
					</label>
					<div className="flex flex-wrap gap-2">
						{usageUrl && (
							<LinkButton variant="outline" to={usageUrl} target="_blank" rel="noreferrer">
								Manage usage
							</LinkButton>
						)}
						<Button variant="ghost" onClick={() => disconnect.mutate()} disabled={disconnect.isPending}>
							{disconnect.isPending ? 'Disconnecting...' : 'Disconnect'}
						</Button>
					</div>
				</div>
			) : (
				<div className="space-y-3">
					<p className="text-ink-muted text-sm">
						Run ingredient lookups and recipe imports on your ChatGPT plan. You need no API key.
					</p>
					<Button
						variant="outline"
						data-oai-siwc-button=""
						onClick={() => connect.mutate()}
						disabled={connect.isPending || result === 'finishing'}
					>
						<img src="/siwc/chatgpt-logo-white.svg" alt="" className="size-4" />
						Continue with ChatGPT
					</Button>
				</div>
			)}

			{connect.error && <p className="text-destructive text-sm">{connect.error.message}</p>}
			{modelsQuery.error && <TRPCError error={modelsQuery.error} />}
			{setModel.error && <TRPCError error={setModel.error} />}
			{disconnect.error && <TRPCError error={disconnect.error} />}

			{result === 'connected' && (
				<Modal onClose={onDismissResult} className="max-w-sm space-y-3 p-4">
					<h2 className="font-medium text-ink">You're using your ChatGPT plan</h2>
					<p className="text-ink-muted text-sm">
						Ingredient lookups, recipe imports and cooked-weight estimates now use your ChatGPT plan. They
						count toward your plan's usage limits.
					</p>
					<div className="flex justify-end">
						<Button onClick={onDismissResult}>Got it</Button>
					</div>
				</Modal>
			)}
		</div>
	)
}
