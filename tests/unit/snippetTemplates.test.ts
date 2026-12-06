import {describe, expect, it} from 'bun:test'
import {
	SNIPPET_TEMPLATES,
	snippetTemplateAlreadyPresent,
	snippetTemplateIds,
	snippetTemplatePaletteId,
	snippetTemplatesForPalette,
	templateToSnippet,
} from '../../src/lib/snippetTemplates.ts'

describe('snippetTemplates', () => {
	it('template ids are unique', () => {
		const ids = snippetTemplateIds()
		expect(new Set(ids).size).toBe(ids.length)
	})

	it('palette ids do not overlap run-snippet ids', () => {
		const tpl = SNIPPET_TEMPLATES[0]
		expect(snippetTemplatePaletteId(tpl.id)).toBe(
			'cmd:add-snippet-template-tpl-git-status',
		)
		expect(snippetTemplatePaletteId(tpl.id)).not.toBe(`cmd:snippet-${tpl.id}`)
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

	it('hides templates that duplicate an existing snippet', () => {
		const snippets = [
			{
				id: 'git-status',
				name: 'Git status',
				command: 'git status',
				sendEnter: true,
			},
		]
		expect(snippetTemplateAlreadyPresent(snippets, SNIPPET_TEMPLATES[0])).toBe(
			true,
		)
		const available = snippetTemplatesForPalette(snippets)
		expect(available.some(t => t.id === 'tpl-git-status')).toBe(false)
		expect(available.some(t => t.id === 'tpl-git-pull')).toBe(true)
	})
})
