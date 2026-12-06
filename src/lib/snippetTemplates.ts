import type {CommandSnippet} from '../types.ts'

/** Built-in palette templates — add to user snippets without auto-run. */
export const SNIPPET_TEMPLATES: readonly CommandSnippet[] = [
	{
		id: 'tpl-git-status',
		name: 'Git status',
		command: 'git status',
		sendEnter: false,
	},
	{
		id: 'tpl-git-pull',
		name: 'Git pull',
		command: 'git pull --ff-only',
		sendEnter: false,
	},
	{
		id: 'tpl-git-push',
		name: 'Git push',
		command: 'git push',
		sendEnter: false,
	},
	{
		id: 'tpl-bun-install',
		name: 'Bun install',
		command: 'bun install',
		sendEnter: false,
	},
	{
		id: 'tpl-bun-test',
		name: 'Bun test',
		command: 'bun test',
		sendEnter: false,
	},
	{
		id: 'tpl-bun-dev',
		name: 'Bun dev',
		command: 'bun run dev',
		sendEnter: false,
	},
	{
		id: 'tpl-opencode',
		name: 'OpenCode',
		command: 'opencode',
		sendEnter: false,
	},
	{
		id: 'tpl-docker-ps',
		name: 'Docker ps',
		command: 'docker ps',
		sendEnter: false,
	},
	{
		id: 'tpl-ls-unix',
		name: 'List directory (bash)',
		command: 'ls -la',
		sendEnter: false,
	},
	{
		id: 'tpl-ls-pwsh',
		name: 'List directory (PowerShell)',
		command: 'Get-ChildItem',
		sendEnter: false,
	},
] as const

export function snippetTemplateIds(): string[] {
	return SNIPPET_TEMPLATES.map(t => t.id)
}

/** Palette command id — distinct from `cmd:snippet-*` run entries. */
export function snippetTemplatePaletteId(templateId: string): string {
	return `cmd:add-snippet-template-${templateId}`
}

export function snippetTemplateAlreadyPresent(
	snippets: readonly CommandSnippet[],
	template: CommandSnippet,
): boolean {
	return snippets.some(
		s =>
			s.id === template.id ||
			s.id.startsWith(`${template.id}-copy`) ||
			(s.command === template.command && s.name === template.name),
	)
}

export function snippetTemplatesForPalette(
	snippets: readonly CommandSnippet[],
): readonly CommandSnippet[] {
	return SNIPPET_TEMPLATES.filter(
		t => !snippetTemplateAlreadyPresent(snippets, t),
	)
}

/** Copy template fields; new id when added to settings (avoids palette id clashes). */
export function templateToSnippet(
	template: CommandSnippet,
	existingIds: Set<string>,
): CommandSnippet {
	let id = template.id
	if (existingIds.has(id)) {
		id = `${template.id}-copy`
		let n = 2
		while (existingIds.has(id)) {
			id = `${template.id}-copy-${n++}`
		}
	}
	return {
		id,
		name: template.name,
		command: template.command,
		sendEnter: template.sendEnter !== false,
	}
}
