/**
 * Named session layouts — machine-local snapshots of tab+pane+split trees
 * (same shape as session.json tabs). Lives beside settings.json; not synced.
 */
import fs from 'node:fs'
import path from 'node:path'
import {settingsDir} from './settingsStore.js'
import type {SessionTab} from './types.js'

export const LAYOUTS_CAP = 20
export const LAYOUT_NAME_MAX = 48

export interface NamedLayout {
	name: string
	savedAt: number
	tabs: SessionTab[]
}

export interface NamedLayoutMeta {
	name: string
	savedAt: number
	tabCount: number
}

export interface LayoutsFile {
	version: 1
	layouts: NamedLayout[]
}

export function layoutsFile(): string {
	return path.join(settingsDir(), 'layouts.json')
}

function writeAtomic(file: string, data: unknown): void {
	const tmp = `${file}.${process.pid}.tmp`
	try {
		fs.writeFileSync(tmp, JSON.stringify(data, null, 2))
		fs.renameSync(tmp, file)
	} catch (err) {
		try {
			fs.unlinkSync(tmp)
		} catch {
			/* nothing to clean up */
		}
		throw err
	}
}

function isValidSessionTab(t: unknown): t is {title: unknown; root: unknown} {
	return (
		!!t &&
		typeof t === 'object' &&
		'root' in (t as Record<string, unknown>) &&
		!!(t as Record<string, unknown>)['root'] &&
		typeof (t as Record<string, unknown>)['root'] === 'object'
	)
}

export function sanitizeSessionTabs(tabs: unknown): SessionTab[] {
	if (!Array.isArray(tabs)) return []
	return tabs.filter(isValidSessionTab).map(t => {
		const rec = t as {
			title?: unknown
			customTitle?: unknown
			pinned?: unknown
			color?: unknown
			root: unknown
		}
		return {
			title: typeof rec.title === 'string' ? rec.title : 'shell',
			customTitle:
				typeof rec.customTitle === 'string' ? rec.customTitle : undefined,
			pinned: rec.pinned === true ? true : undefined,
			color: typeof rec.color === 'string' ? rec.color : undefined,
			root: rec.root,
		}
	})
}

export function normalizeLayoutName(raw: string): string | null {
	const name = raw.replace(/\s+/g, ' ').trim()
	if (!name) return null
	if (name.length > LAYOUT_NAME_MAX) return name.slice(0, LAYOUT_NAME_MAX)
	return name
}

function loadAll(): NamedLayout[] {
	try {
		const file = layoutsFile()
		if (!fs.existsSync(file)) return []
		const raw = JSON.parse(
			fs.readFileSync(file, 'utf-8'),
		) as Partial<LayoutsFile>
		if (!raw || !Array.isArray(raw.layouts)) return []
		const out: NamedLayout[] = []
		for (const entry of raw.layouts) {
			if (!entry || typeof entry !== 'object') continue
			const name = normalizeLayoutName(
				typeof entry.name === 'string' ? entry.name : '',
			)
			if (!name) continue
			const tabs = sanitizeSessionTabs(entry.tabs)
			if (tabs.length === 0) continue
			const savedAt =
				typeof entry.savedAt === 'number' && Number.isFinite(entry.savedAt)
					? entry.savedAt
					: 0
			out.push({name, savedAt, tabs})
		}
		return out.slice(0, LAYOUTS_CAP)
	} catch {
		return []
	}
}

function persist(layouts: NamedLayout[]): void {
	try {
		if (!fs.existsSync(settingsDir()))
			fs.mkdirSync(settingsDir(), {recursive: true})
		const state: LayoutsFile = {
			version: 1,
			layouts: layouts.slice(0, LAYOUTS_CAP),
		}
		writeAtomic(layoutsFile(), state)
	} catch {
		/* best-effort */
	}
}

/** Newest-first list for the palette / Settings. */
export function listLayouts(): NamedLayoutMeta[] {
	return loadAll()
		.slice()
		.sort((a, b) => b.savedAt - a.savedAt)
		.map(l => ({
			name: l.name,
			savedAt: l.savedAt,
			tabCount: l.tabs.length,
		}))
}

export function getLayout(name: string): NamedLayout | null {
	const key = normalizeLayoutName(name)
	if (!key) return null
	const lower = key.toLowerCase()
	return loadAll().find(l => l.name.toLowerCase() === lower) ?? null
}

export function saveLayout(
	name: string,
	tabs: SessionTab[],
): {ok: boolean; name?: string; error?: string} {
	const key = normalizeLayoutName(name)
	if (!key) return {ok: false, error: 'Name required'}
	const cleanTabs = sanitizeSessionTabs(tabs)
	if (cleanTabs.length === 0) return {ok: false, error: 'No tabs to save'}

	const layouts = loadAll()
	const lower = key.toLowerCase()
	const next: NamedLayout = {
		name: key,
		savedAt: Date.now(),
		tabs: cleanTabs,
	}
	const idx = layouts.findIndex(l => l.name.toLowerCase() === lower)
	if (idx >= 0) {
		layouts[idx] = next
	} else {
		if (layouts.length >= LAYOUTS_CAP) {
			return {
				ok: false,
				error: `Layout limit reached (${LAYOUTS_CAP}). Delete one first.`,
			}
		}
		layouts.unshift(next)
	}
	persist(layouts)
	return {ok: true, name: key}
}

export function deleteLayout(name: string): {ok: boolean; error?: string} {
	const key = normalizeLayoutName(name)
	if (!key) return {ok: false, error: 'Name required'}
	const lower = key.toLowerCase()
	const layouts = loadAll()
	const next = layouts.filter(l => l.name.toLowerCase() !== lower)
	if (next.length === layouts.length) return {ok: false, error: 'Not found'}
	persist(next)
	return {ok: true}
}

/** Test helper — wipe in-memory assumptions by rewriting empty file. */
export function resetLayoutsForTests(): void {
	try {
		const file = layoutsFile()
		if (fs.existsSync(file)) fs.unlinkSync(file)
	} catch {
		/* ignore */
	}
}
