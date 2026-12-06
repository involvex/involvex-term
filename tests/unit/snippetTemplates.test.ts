import {describe, expect, it} from 'bun:test'
import {
	SNIPPET_TEMPLATES,
	snippetTemplateIds,
	templateToSnippet,
} from '../../src/lib/snippetTemplates.ts'

describe('snippetTemplates', () => {
	it('template ids are unique', () => {
		const ids = snippetTemplateIds()
		expect(new Set(ids).size).toBe(ids.length)
	})

	it('templateToSnippet avoids id collision with settings', () => {
		const existing = new Set(['tpl-git-status'])
		const snip = templateToSnippet(SNIPPET_TEMPLATES[0], existing)
		expect(snip.id).toBe('tpl-git-status-copy')
		expect(snip.command).toBe('git status')
	})

	it('keeps tpl id when not taken', () => {
		const snip = templateToSnippet(SNIPPET_TEMPLATES[1], new Set())
		expect(snip.id).toBe('tpl-git-pull')
	})
})
