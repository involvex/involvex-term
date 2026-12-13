import {afterEach, beforeEach, describe, expect, it} from 'bun:test'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
	LAYOUTS_CAP,
	deleteLayout,
	getLayout,
	layoutsFile,
	listLayouts,
	normalizeLayoutName,
	resetLayoutsForTests,
	sanitizeSessionTabs,
	saveLayout,
} from '../../electron/sessionLayouts.ts'
import {setSettingsHome} from '../../electron/settingsStore.ts'

const scratchDirs: string[] = []

const sampleTabs = [
	{
		title: 'repo',
		customTitle: 'work',
		pinned: true,
		color: '#aabbcc',
		root: {
			kind: 'split',
			id: 's1',
			dir: 'vertical',
			ratio: 0.4,
			first: {
				kind: 'leaf',
				paneId: 'p1',
				cwd: 'D:\\repos\\a',
				profileId: 'pwsh',
			},
			second: {
				kind: 'leaf',
				paneId: 'p2',
				cwd: 'D:\\repos\\b',
				profileId: 'cmd',
			},
		},
	},
]

beforeEach(() => {
	const home = fs.mkdtempSync(path.join(os.tmpdir(), 'ivx-layouts-'))
	scratchDirs.push(home)
	setSettingsHome(home)
	resetLayoutsForTests()
})

afterEach(() => {
	setSettingsHome(null)
	resetLayoutsForTests()
	while (scratchDirs.length) {
		fs.rmSync(scratchDirs.pop()!, {recursive: true, force: true})
	}
})

describe('sanitizeSessionTabs', () => {
	it('keeps cwd and profileId on leaves', () => {
		const tabs = sanitizeSessionTabs(sampleTabs)
		expect(tabs).toHaveLength(1)
		expect(tabs[0]!.title).toBe('repo')
		expect(tabs[0]!.customTitle).toBe('work')
		expect(tabs[0]!.pinned).toBe(true)
		const root = tabs[0]!.root as {
			first: {cwd?: string; profileId?: string}
			second: {cwd?: string; profileId?: string}
		}
		expect(root.first.cwd).toBe('D:\\repos\\a')
		expect(root.first.profileId).toBe('pwsh')
		expect(root.second.profileId).toBe('cmd')
	})

	it('drops invalid entries', () => {
		expect(
			sanitizeSessionTabs([null, {title: 'x'}, sampleTabs[0]]),
		).toHaveLength(1)
	})
})

describe('normalizeLayoutName', () => {
	it('trims and rejects empty', () => {
		expect(normalizeLayoutName('  work  ')).toBe('work')
		expect(normalizeLayoutName('   ')).toBeNull()
	})
})

describe('sessionLayouts round-trip', () => {
	it('saves and loads tabs with cwd/profileId/split tree', () => {
		const res = saveLayout('Work', sampleTabs)
		expect(res.ok).toBe(true)
		expect(res.name).toBe('Work')
		expect(fs.existsSync(layoutsFile())).toBe(true)

		const got = getLayout('work')
		expect(got).not.toBeNull()
		expect(got!.name).toBe('Work')
		expect(got!.tabs).toEqual(sanitizeSessionTabs(sampleTabs))

		const meta = listLayouts()
		expect(meta).toHaveLength(1)
		expect(meta[0]!.name).toBe('Work')
		expect(meta[0]!.tabCount).toBe(1)
	})

	it('upserts by case-insensitive name', () => {
		saveLayout('dev', sampleTabs)
		const second = [
			{
				title: 'only',
				root: {
					kind: 'leaf',
					paneId: 'p9',
					cwd: 'C:\\tmp',
					profileId: 'pwsh',
				},
			},
		]
		saveLayout('DEV', second)
		expect(listLayouts()).toHaveLength(1)
		expect(getLayout('dev')!.tabs).toHaveLength(1)
		expect((getLayout('dev')!.tabs[0]!.root as {paneId: string}).paneId).toBe(
			'p9',
		)
	})

	it('deletes by name', () => {
		saveLayout('temp', sampleTabs)
		expect(deleteLayout('TEMP').ok).toBe(true)
		expect(getLayout('temp')).toBeNull()
		expect(listLayouts()).toEqual([])
	})

	it('rejects save past LAYOUTS_CAP', () => {
		for (let i = 0; i < LAYOUTS_CAP; i++) {
			expect(saveLayout(`L${i}`, sampleTabs).ok).toBe(true)
		}
		const overflow = saveLayout('overflow', sampleTabs)
		expect(overflow.ok).toBe(false)
		expect(overflow.error).toContain(String(LAYOUTS_CAP))
	})
})
