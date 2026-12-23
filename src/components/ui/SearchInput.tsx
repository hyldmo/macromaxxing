import { type FC, useEffect, useState } from 'react'
import { useNavigationType, useSearchParams } from 'react-router'
import { Input } from './Input'

export interface SearchInputProps {
	placeholder: string
}

/**
 * Search box mirrored to `?search=`; pages read the term from the URL. It holds its own text because a
 * navigation commits asynchronously, so an input bound to the URL drops the keys typed in between.
 */
export const SearchInput: FC<SearchInputProps> = ({ placeholder }) => {
	const [searchParams, setSearchParams] = useSearchParams()
	const urlSearch = searchParams.get('search') ?? ''
	const navigationType = useNavigationType()
	const [value, setValue] = useState(urlSearch)

	// Typing only ever REPLACEs, so any other type is a link or back/forward changing the term.
	useEffect(() => {
		if (navigationType !== 'REPLACE') setValue(urlSearch)
	}, [urlSearch, navigationType])

	const handleChange = (next: string) => {
		setValue(next)
		setSearchParams(
			params => {
				if (next) params.set('search', next)
				else params.delete('search')
				return params
			},
			// The page's own query fetches the results, so the loader must not hold up the URL.
			{ replace: true, defaultShouldRevalidate: false }
		)
	}

	return <Input placeholder={placeholder} value={value} onChange={e => handleChange(e.target.value)} />
}
