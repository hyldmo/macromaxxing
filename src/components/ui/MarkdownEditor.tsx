import {
	headingsPlugin,
	linkPlugin,
	listsPlugin,
	MDXEditor,
	type MDXEditorMethods,
	markdownShortcutPlugin,
	quotePlugin
} from '@mdxeditor/editor'
import { type FC, useEffect, useRef } from 'react'
import { cn } from '~/lib'

export interface MarkdownEditorProps {
	value: string
	onChange: (value: string) => void
	onBlur?: () => void
	readOnly?: boolean
	placeholder?: string
	className?: string
}

const plugins = [headingsPlugin(), listsPlugin(), quotePlugin(), linkPlugin(), markdownShortcutPlugin()]

export const MarkdownEditor: FC<MarkdownEditorProps> = ({
	value,
	onChange,
	onBlur,
	readOnly,
	placeholder,
	className
}) => {
	const editor = useRef<MDXEditorMethods>(null)
	// MDXEditor only reads the markdown prop on mount. Sync external changes without moving the caret on typing.
	const latest = useRef(value)
	useEffect(() => {
		if (latest.current !== value) {
			latest.current = value
			editor.current?.setMarkdown(value)
		}
	}, [value])
	return (
		<MDXEditor
			ref={editor}
			markdown={value}
			onChange={(text, initial) => {
				if (initial || text === latest.current) return
				latest.current = text
				onChange(text)
			}}
			onBlur={onBlur}
			plugins={readOnly ? [] : plugins}
			readOnly={readOnly}
			placeholder={placeholder}
			className={cn('mdxeditor-root', className)}
			contentEditableClassName="mdxeditor-content prose prose-invert prose-sm min-h-[150px] max-w-none px-3 py-2 text-ink"
		/>
	)
}
