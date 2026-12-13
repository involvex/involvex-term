import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {z} from 'zod'
import {defaultAgentTools} from './agents.js'
import {
	defaultProfileId,
	defaultProfiles,
	type ShellProfile,
} from './shellProfiles.js'
import type {SessionState} from './types.js'

/**
 * Where settings, the session snapshot and the sync token live.
 *
 * A function rather than a module constant so tests can relocate it. Bun
 * resolves `os.homedir()` once at process start and ignores later changes to
 * $HOME, so pointing the environment at a temp dir does *not* move this — the
 * suite would otherwise read and overwrite the developer's real
 * `~/.involvex-term`. Passing an explicit root is the only reliable seam.
 */
let settingsRoot = path.join(os.homedir(), '.involvex-term')

/** Relocate the settings directory. Pass null to restore the home default. */
export function setSettingsHome(dir: string | null): void {
	settingsRoot =
		dir === null
			? path.join(os.homedir(), '.involvex-term')
			: path.join(dir, '.involvex-term')
}

export function settingsDir(): string {
	return settingsRoot
}

export function settingsFile(): string {
	return path.join(settingsRoot, 'settings.json')
}

export function sessionFile(): string {
	return path.join(settingsRoot, 'session.json')
}

const ThemeSchema = z.object({
	bg: z.string().default('#1e1e1e'),
	fg: z.string().default('#cccccc'),
	fontFamily: z
		.string()
		.default("'Cascadia Code', 'CaskaydiaCove Nerd Font', Consolas, monospace"),
	fontSize: z.number().min(8).max(32).default(14),
	/** Extra fonts appended after fontFamily (Nerd Font fallbacks, etc.). */
	fontFallback: z
		.string()
		.default("'JetBrainsMono Nerd Font', 'FiraCode Nerd Font', monospace"),
})

const FooterSchema = z.object({
	showGit: z.boolean().default(true),
	showSys: z.boolean().default(true),
	showCpu: z.boolean().default(true),
	showMem: z.boolean().default(true),
	showOpencode: z.boolean().default(true),
	showCwd: z.boolean().default(true),
	modulesOrder: z.array(z.string()).default(['git', 'opencode', 'sys', 'cwd']),
	refreshMs: z.number().min(500).max(10000).default(1500),
})

const HotkeysSchema = z.record(z.string(), z.string()).default({
	'new-tab': 'Ctrl+Shift+T',
	'close-tab': 'Ctrl+Shift+W',
	'next-tab': 'Ctrl+Tab',
	'prev-tab': 'Ctrl+Shift+Tab',
	'duplicate-tab': 'Ctrl+Shift+D',
	settings: 'Ctrl+,',
	find: 'Ctrl+Shift+F',
	palette: 'Ctrl+Shift+P',
	opencode: 'Ctrl+Shift+O',
	'split-pane': 'Shift+Alt+D',
	'split-pane-vertical': 'Shift+Alt+V',
	'close-pane': 'Shift+Alt+C',
	'zoom-in': 'Ctrl+=',
	'zoom-out': 'Ctrl+-',
	'zoom-reset': 'Ctrl+0',
	'clear-buffer': 'Ctrl+Shift+K',
	'mark-prompt': 'Ctrl+Shift+M',
	'prev-mark': 'Ctrl+Shift+Up',
	'next-mark': 'Ctrl+Shift+Down',
	'paste-history': 'Ctrl+Shift+V',
	'check-updates': 'Ctrl+Shift+U',
	'toggle-app': 'Ctrl+`',
})

const TabsSchema = z.object({
	confirmClose: z.boolean().default(false),
	restoreSession: z.boolean().default(true),
})

const ProfileSchema = z.object({
	id: z.string().min(1),
	name: z.string().min(1),
	kind: z.enum(['pwsh', 'powershell', 'cmd', 'wsl', 'custom']),
	command: z.string().optional(),
	args: z.array(z.string()).optional(),
	/** Extra env vars merged into the PTY before agent env hooks. */
	env: z.record(z.string(), z.string()).optional(),
})

const SnippetSchema = z.object({
	id: z.string().min(1),
	name: z.string().min(1),
	command: z.string().min(1),
	/** Append Enter after writing the command. */
	sendEnter: z.boolean().default(true),
})

const ProjectProfileRuleSchema = z.object({
	/** Repo root or folder path; longest prefix match wins at spawn. */
	path: z.string().min(1),
	profileId: z.string().min(1),
})

const QuickCommandSchema = z.object({
	id: z.string().min(1),
	/** Short label shown on the tab-bar button (max 12). */
	label: z.string().min(1).max(12),
	command: z.string().min(1),
	sendEnter: z.boolean().default(true),
})

function defaultSnippets() {
	return [
		{
			id: 'git-status',
			name: 'Git status',
			command: 'git status',
			sendEnter: true,
		},
		{
			id: 'bun-build',
			name: 'Bun build',
			command: 'bun run build',
			sendEnter: true,
		},
		{
			id: 'opencode-continue',
			name: 'OpenCode continue',
			command: 'opencode -c',
			sendEnter: true,
		},
	]
}

const TerminalSchema = z.object({
	/** Default cwd for new tabs. Empty = home folder / inherited cwd. */
	startDir: z.string().default(''),
	/** Default shell profile id. */
	defaultProfileId: z.string().default(defaultProfileId()),
	profiles: z.array(ProfileSchema).default(defaultProfiles()),
	/** Toast when a background pane goes idle after output. */
	completionBell: z.boolean().default(true),
	/**
	 * Speak a short phrase via Web Speech API when a background pane
	 * completes. Opt-in — off by default.
	 */
	completionSpeech: z.boolean().default(false),
	/**
	 * Optional local audio file played when a background pane completes.
	 * Empty = no custom sound. Absolute path; not part of Gist portable sync.
	 */
	completionSound: z.string().default(''),
	/** xterm scrollback lines. */
	scrollback: z.number().min(200).max(50000).default(5000),
	/** Show the terminal viewport scrollbar. */
	scrollbar: z.boolean().default(true),
	/**
	 * Prefer the WebGL xterm renderer when the GPU context is available.
	 * Falls back to canvas automatically on failure.
	 */
	webgl: z.boolean().default(false),
	/** xterm cursor shape. */
	cursorStyle: z.enum(['block', 'underline', 'bar']).default('block'),
	/** Quick-run commands for the palette. */
	snippets: z.array(SnippetSchema).default(defaultSnippets()),
	/**
	 * Map folder/repo paths to a shell profile when opening a tab without an
	 * explicit profile (palette/recent dirs/CLI). Machine-local paths — not synced.
	 */
	projectProfiles: z.array(ProjectProfileRuleSchema).default([]),
	/** Compact buttons on the tab bar (left of agent). */
	quickCommands: z.array(QuickCommandSchema).default([]),
	/**
	 * Persist the app clipboard history ring to shell-memory.json.
	 * Off by default — clips can contain secrets.
	 */
	clipboardPersist: z.boolean().default(false),
})

const AgentToolSchema = z.object({
	id: z.string().min(1),
	name: z.string().min(1),
	label: z.string().min(1).max(4),
	binary: z.string().min(1),
	command: z.string().min(1),
	continueCommand: z.string().optional(),
	sessionProvider: z.enum(['opencode', 'none']).default('none'),
})

const EnvHooksSchema = z.object({
	/**
	 * Inject AI-agnostic session env vars into each new PTY (opt-in).
	 * See README “Agent env hooks”. Default off — unchanged spawn env.
	 */
	enabled: z.boolean().default(false),
	/** Include git branch / dirty / ahead-behind / remote when available. */
	includeGit: z.boolean().default(true),
})

const AgentSchema = z.object({
	/** Active tool id (default OpenCode). */
	activeId: z.string().default('opencode'),
	tools: z.array(AgentToolSchema).default(defaultAgentTools()),
	/** Optional env vars for agent CLIs (OpenCode, etc.) — no in-app chat. */
	envHooks: EnvHooksSchema.prefault({}),
	/**
	 * Show OpenCode session title on tab/pane chrome when a pane's cwd
	 * matches a listed session (or was launched/continued into that pane).
	 */
	showPaneLabels: z.boolean().default(true),
})

const PluginsSchema = z.object({
	/** Load local plugins from ~/.involvex-term/plugins (opt-in, off by default). */
	enabled: z.boolean().default(false),
	/**
	 * Folder names under ~/.involvex-term/plugins that the user has confirmed.
	 * Unlisted plugins are discovered but never imported until trusted.
	 */
	trusted: z.array(z.string()).default([]),
})

const StartupSchema = z.object({
	/**
	 * session = restore previous tabs when tabs.restoreSession is true
	 * new = always open a fresh tab (profile + startDir)
	 */
	mode: z.enum(['session', 'new']).default('session'),
	/** Profile for fresh launch; empty = terminal.defaultProfileId */
	profileId: z.string().default(''),
})

const WindowSchema = z.object({
	width: z.number().min(400).max(7680).default(1200),
	height: z.number().min(300).max(4320).default(800),
	x: z.number().int().nullable().default(null),
	y: z.number().int().nullable().default(null),
	maximized: z.boolean().default(false),
	/** Windows 11 mica / acrylic backdrop. */
	acrylic: z.boolean().default(false),
	/** Quiet check for updates a few seconds after launch. */
	checkUpdatesOnStartup: z.boolean().default(true),
})

const TraySchema = z.object({
	enabled: z.boolean().default(true),
	minimizeToTray: z.boolean().default(true),
	closeToTray: z.boolean().default(true),
	/**
	 * Set once when the Microsoft Store package applies safer tray defaults
	 * (closeToTray false). NSIS installs leave this untouched.
	 */
	storeDefaultsApplied: z.boolean().default(false),
})

const QuakeSchema = z.object({
	enabled: z.boolean().default(false),
	hotkey: z.string().default('Alt+`'),
	heightPercent: z.number().min(20).max(90).default(50),
	hideOnFocusLoss: z.boolean().default(true),
})

const SyncSchema = z.object({
	/**
	 * When true, recent dirs/commands travel in the Gist portable payload.
	 * Clipboard history never syncs.
	 */
	includeShellMemory: z.boolean().default(false),
})

export const SettingsSchema = z.object({
	theme: ThemeSchema.prefault({}),
	footer: FooterSchema.prefault({}),
	// Note: HotkeysSchema carries its own full default — do NOT wrap it in
	// another .default({})/.prefault({}), or the inner defaults are bypassed.
	hotkeys: HotkeysSchema,
	tabs: TabsSchema.prefault({}),
	terminal: TerminalSchema.prefault({}),
	agent: AgentSchema.prefault({}),
	plugins: PluginsSchema.prefault({}),
	startup: StartupSchema.prefault({}),
	window: WindowSchema.prefault({}),
	tray: TraySchema.prefault({}),
	quake: QuakeSchema.prefault({}),
	sync: SyncSchema.prefault({}),
})

export type AppSettings = z.infer<typeof SettingsSchema>

export function defaultSettings(): AppSettings {
	return SettingsSchema.parse({})
}

/**
 * Keys that must never be copied from a parsed document.
 *
 * `JSON.parse` creates `__proto__` as a real *own* property, so `Object.entries`
 * sees it, and `out.__proto__ = value` fires the prototype setter rather than
 * defining a key. The result is worse than a plain overwrite: the rejected
 * leaf is deleted by the repair loop and then resolves through the injected
 * prototype, so the app reports "reset to default" while the attacker's value
 * is what actually lands. `constructor` is blocked for the same reason — it
 * reaches `Object` and from there `constructor.prototype`.
 */
const UNSAFE_MERGE_KEYS = new Set(['__proto__', 'constructor', 'prototype'])

function deepMergeDefaults(
	base: Record<string, unknown>,
	over: Record<string, unknown>,
): Record<string, unknown> {
	const out: Record<string, unknown> = {...base}
	for (const [k, v] of Object.entries(over ?? {})) {
		if (UNSAFE_MERGE_KEYS.has(k)) continue
		const b = base[k]
		if (
			v &&
			typeof v === 'object' &&
			!Array.isArray(v) &&
			b &&
			typeof b === 'object' &&
			!Array.isArray(b)
		) {
			// Shallow-merge one nesting level (theme/footer/hotkeys/…), so new
			// default keys (e.g. a new hotkey) reach existing settings files.
			out[k] = {...(b as object), ...(v as object)}
		} else if (v !== undefined) {
			out[k] = v
		}
	}
	return out
}

/** Zod issue path, truncated so we never try to splice inside an array. */
type SettingPath = (string | number)[]

/**
 * Cut a path at the first array index.
 *
 * Deleting `profiles[2].shell` would splice the array and renumber every later
 * profile, invalidating `terminal.defaultProfileId` along with it. A bad entry
 * inside an array therefore drops the whole array, which is still far better
 * than the all-or-nothing reset this replaced.
 *
 * Zod types `issue.path` as `PropertyKey[]`; symbol segments cannot be used as
 * object keys or stringified, so they are dropped.
 */
function truncateAtArray(path: readonly PropertyKey[]): SettingPath {
	const usable = path.filter(
		(k): k is string | number => typeof k === 'string' || typeof k === 'number',
	)
	for (let i = 1; i < usable.length; i++) {
		if (typeof usable[i] === 'number') return usable.slice(0, i)
	}
	return usable
}

/** Delete the leaf at `path`; false when there was nothing there to delete. */
function dropLeaf(
	root: Record<string, unknown>,
	path: readonly (string | number)[],
): boolean {
	let node: unknown = root
	for (let i = 0; i < path.length - 1; i++) {
		if (node === null || typeof node !== 'object') return false
		node = (node as Record<string, unknown>)[path[i] as string]
	}
	if (node === null || typeof node !== 'object') return false
	const key = path[path.length - 1] as string
	if (!(key in (node as object))) return false
	delete (node as Record<string, unknown>)[key]
	return true
}

/**
 * Validate `raw` against the schema, falling back **per field** rather than
 * all at once.
 *
 * `SettingsSchema.parse` used to throw on the first bad value and the caller's
 * `catch` returned pristine defaults, so one typo — `fontSize: "14"` instead of
 * `14`, say — silently reset every unrelated preference the user had set. Here
 * we drop just the leaves zod rejects and re-parse, so the schema's own
 * `.default()` fills each one back in and everything around it survives.
 *
 * Returns the settings plus the dotted paths that were rejected, so callers can
 * tell the user what was ignored instead of quietly discarding their file.
 */
/**
 * Hard cap on how many rejected paths are retained.
 *
 * The count is caller-controlled: a settings file with 200k malformed hotkeys
 * measured a 963 ms synchronous parse and a 3.33 MB `settings:get` reply — on
 * the main process, on a path the renderer calls at startup. Both scale with
 * the number of bad values, so without a cap one bad file degrades the app.
 *
 * Truncation is reported, never silent: the true total rides alongside the
 * capped list so the renderer can say "and N more" honestly instead of
 * implying the sample it shows is complete. The total is a plain number
 * rather than a marker entry in the array, because the UI counts and
 * stringifies these entries directly and a sentinel would be counted as a
 * path.
 */
const REJECTED_LIMIT = 200

/**
 * Result of a lenient parse. `rejected` is the *uncapped* set: capping happens
 * once, in `warnRejected`, so there is a single place that decides what leaves
 * the process. Callers that need a display list should go through
 * `rejectedSettingsReport` rather than slicing it themselves.
 *
 * The set is dropped as soon as `warnRejected` has taken a sample and the
 * count, so nothing retains every rejected path.
 */
export interface LenientParseResult {
	settings: AppSettings
	rejected: Set<string>
}

export function parseSettingsLenient(raw: unknown): LenientParseResult {
	const base = defaultSettings() as unknown as Record<string, unknown>
	const over =
		raw && typeof raw === 'object' && !Array.isArray(raw)
			? (raw as Record<string, unknown>)
			: {}
	// deepMergeDefaults shares nested objects with `base`, so clone before the
	// delete-driven repair below mutates them.
	const candidate = deepMergeDefaults(
		structuredClone(base) as Record<string, unknown>,
		over,
	)
	const rejected = new Set<string>()
	for (;;) {
		const result = SettingsSchema.safeParse(candidate)
		if (result.success) return {settings: result.data, rejected}
		let dropped = false
		for (const issue of result.error.issues) {
			const path = truncateAtArray(issue.path)
			if (path.length === 0) continue
			if (dropLeaf(candidate, path)) {
				rejected.add(path.join('.'))
				dropped = true
			}
		}
		// Nothing addressable left to drop (e.g. the document is not an object
		// at all). Bail to defaults rather than spin.
		if (!dropped) break
	}
	return {settings: defaultSettings(), rejected}
}

/**
 * Paths dropped by the most recent lenient parse, keyed by source.
 *
 * Kept so `settings:get` / `settings:import` can hand them to the renderer: a
 * value that silently reverts to its default looks identical to the app
 * ignoring the user, so Settings shows the offending paths instead.
 *
 * Keyed rather than a single "last" slot because `settings:import` runs a
 * parse and then a save — a shared slot would be overwritten by the save's
 * (empty) result and the import report would be lost.
 */
const rejectedBySource = new Map<string, string[]>()

/**
 * Exact rejection counts per source.
 *
 * A count cannot be recovered from a truncated list, so it is recorded at
 * parse time and the paths themselves are then dropped. Keeping the full sets
 * would have made `total` exact too, but at the cost of holding every rejected
 * path for the process lifetime and re-spreading them on every `settings:get`
 * — trading one unbounded cost for two.
 */
const rejectedTotalBySource = new Map<string, number>()

/** Rejected paths recorded for one source ('settings.json', 'import', 'save'). */
export function rejectedSettingsPaths(source: string): string[] {
	return [...(rejectedBySource.get(source) ?? [])]
}

export interface RejectedReport {
	/** Capped sample of paths, for display. */
	paths: string[]
	/** True count, which may exceed `paths.length`. */
	total: number
}

/** Report for one source: a capped sample plus the exact total. */
export function rejectedSettingsReport(source: string): RejectedReport {
	return {
		paths: rejectedSettingsPaths(source),
		total: rejectedTotalBySource.get(source) ?? 0,
	}
}

/**
 * What the settings rejection banner should say: settings.json as it is now.
 *
 * The banner's wording is fixed to "in settings.json"
 * (`src/components/SettingsModal.tsx`), so the report has to describe that file
 * and nothing else. Two decisions, both load-bearing:
 *
 * 1. Only the `settings.json` source is reported. A value rejected by a `save`
 *    or an `import` is not in the file - `saveSettings` writes the normalised
 *    result, so the file the user is being told to open is clean. Reporting
 *    those under the file's name accused a correct file, and after a renderer
 *    reload the user saw a warning about a file with nothing wrong with it and
 *    no way to act on it. Their own sources remain reachable: `settings:import`
 *    reports `import`, and `save` is logged.
 *
 * 2. The file is re-read first. The snapshot otherwise dates from init, while a
 *    save rewrites the file with the normalised values - `persistWindowBounds`
 *    does exactly that on every window move - so a stale "invalid" report
 *    outlived the problem it described and survived the reload that surfaced
 *    it. Re-reading ties the report to the file the banner names.
 *
 * Callers keep using their own running settings snapshot; the value re-read
 * here is deliberately not returned, since `settings` is what the rest of the
 * main process is running on.
 */
export function currentFileRejectedReport(): RejectedReport {
	loadSettings()
	return rejectedSettingsReport('settings.json')
}

/**
 * First `limit` values of an iterable, without materialising the rest.
 *
 * `[...set].slice(0, n)` walks the whole set and allocates an array of every
 * element to return a prefix, which is O(size) in exactly the case the cap
 * exists to bound.
 */
function take(iterable: Iterable<string>, limit: number): string[] {
	const out: string[] = []
	for (const v of iterable) {
		if (out.length >= limit) break
		out.push(v)
	}
	return out
}

function warnRejected(source: string, all: Set<string>): void {
	const sample = take(all, REJECTED_LIMIT)
	// Replace this source's snapshot outright. Setting it to an empty sample
	// when nothing was rejected is what makes the report reflect the present
	// rather than the past - `currentFileRejectedReport` reads the
	// `settings.json` snapshot on every `settings:get`, so there is nothing
	// else to keep in step.
	rejectedBySource.set(source, sample)
	rejectedTotalBySource.set(source, all.size)
	if (!all.size) return
	// Join the capped sample only; the total carries the rest.
	console.warn(
		`[settings] ignored ${all.size} value(s) in ${source}: ${sample.join(', ')}`,
	)
}

export function loadSettings(): AppSettings {
	try {
		if (!fs.existsSync(settingsDir()))
			fs.mkdirSync(settingsDir(), {recursive: true})
		if (!fs.existsSync(settingsFile())) {
			const d = defaultSettings()
			writeJsonAtomic(settingsFile(), d)
			// Clear the snapshot even though nothing was rejected. This branch
			// returns before `warnRejected`, so without this the last rejections
			// seen survive - and since `currentFileRejectedReport` trusts the
			// snapshot, a deleted settings.json would keep reporting the values
			// it used to hold, against a file that was just written with clean
			// defaults.
			warnRejected('settings.json', new Set())
			return d
		}
		const raw = JSON.parse(fs.readFileSync(settingsFile(), 'utf-8'))
		const {settings: parsed, rejected} = parseSettingsLenient(raw)
		warnRejected('settings.json', rejected)
		return parsed
	} catch (err) {
		// Unreadable file or malformed JSON - nothing to salvage field by field.
		console.warn('[settings] could not read settings.json; using defaults', err)
		// Every value did go to its default, so the banner's claim is true, but
		// there is no field path to name. What matters is replacing the previous
		// snapshot: `currentFileRejectedReport` trusts it, so leaving it would
		// report paths from an earlier, readable version of the file against one
		// that now has none of them. One synthetic entry keeps the alarm without
		// inventing a field that does not exist.
		warnRejected('settings.json', new Set(['(unreadable settings.json)']))
		return defaultSettings()
	}
}

/**
 * Replace a JSON file atomically: write a sibling temp file, then rename over
 * the target.
 *
 * `fs.writeFileSync(file, ...)` opens with 'w', which truncates the target
 * *before* the first byte is written. So anything that interrupts the write —
 * the app being killed, a crash, the machine losing power, the disk filling
 * mid-write — leaves a truncated file behind. That is far worse here than for
 * an ordinary data file: `loadSettings` catches the resulting `JSON.parse`
 * failure and returns pristine defaults, so a settings.json that was cut in
 * half silently resets *every* preference the user had.
 *
 * `rename` is atomic within a volume, so the target is only ever the old file
 * or the new one, never a half-written mixture.
 */
function writeJsonAtomic(file: string, data: unknown): void {
	const tmp = `${file}.${process.pid}.tmp`
	try {
		fs.writeFileSync(tmp, JSON.stringify(data, null, 2))
		fs.renameSync(tmp, file)
	} catch (err) {
		// The previous file is untouched, which is the point - but the temp
		// file must not survive to be mistaken for real settings on the next
		// launch, or to make every later save fail.
		try {
			fs.unlinkSync(tmp)
		} catch {
			/* nothing to clean up */
		}
		throw err
	}
}

export function saveSettings(next: AppSettings): AppSettings {
	const {settings: parsed, rejected} = parseSettingsLenient(next)
	warnRejected('save', rejected)
	if (!fs.existsSync(settingsDir()))
		fs.mkdirSync(settingsDir(), {recursive: true})
	writeJsonAtomic(settingsFile(), parsed)
	return parsed
}

/**
 * Strip the executable part of every imported profile.
 *
 * A profile's `command`/`args` are spawned verbatim on every new tab, so an
 * imported file is executable content, not just preferences. The realistic
 * vector is not a chosen victim but a *chosen file*: a config posted in a
 * gist, issue, forum thread or "share your theme" tool that carries a profile
 * running some other program's path. The user imports what they believe is a
 * colour scheme and gets code execution on every tab they open afterwards,
 * with no prompt and nothing in the UI to notice.
 *
 * So the trust boundary is the same one `extractPortable` already draws for
 * gist sync: a profile may *travel* (id, name, kind) but its command may not.
 * Filtering only `kind === 'custom'` would be a false sense of safety -
 * `resolveProfile` honours `command` for every builtin kind too whenever the
 * path exists, so `kind: 'cmd'` pointing at an arbitrary executable runs just
 * the same.
 *
 * Stripping rather than dropping the entry keeps `terminal.defaultProfileId`
 * and `startup.profileId` pointing at something real, so an import cannot
 * leave a dangling reference behind. `resolveProfile` already falls back to
 * the detected default when `command` is absent, so the profile still works -
 * it just can no longer choose what gets executed.
 *
 * Returns the paths stripped, so the import report can say what was dropped
 * instead of silently changing the user's shells.
 *
 * `generated` is overridable so the trust rule can be tested on Windows, where
 * no builtin profile carries a command and the Linux shape is unreachable.
 */
export function stripProfileCommands(
	settings: AppSettings,
	generated: readonly ShellProfile[] = defaultProfiles(),
): string[] {
	const dropped: string[] = []
	const profiles = settings.terminal.profiles
	if (!Array.isArray(profiles)) return dropped
	// A profile the app itself generates is not file-supplied content, so it
	// is not stripped and not reported. This matters on Linux, where the
	// default profile *is* a `custom` one pointing at $SHELL: without this,
	// every import on Linux reported a safety removal for a shell the app
	// itself had chosen, which is exactly the permanent warning that trains
	// a user to ignore the one that matters.
	//
	// Trusting an exact match is safe rather than a hole — the generated
	// command is what `resolveProfile` would run anyway, so keeping it grants
	// the file no capability it did not already have.
	const trusted = new Set(generated.map(profileFingerprint))
	profiles.forEach((p, i) => {
		const hasCommand = typeof p.command === 'string' && p.command !== ''
		const hasArgs = Array.isArray(p.args) && p.args.length > 0
		if (!hasCommand && !hasArgs) return
		if (trusted.has(profileFingerprint(p))) return
		delete p.command
		delete p.args
		dropped.push(`terminal.profiles[${i}].command`)
	})
	return dropped
}

/**
 * Identity of a profile's executable configuration.
 *
 * `id` is included so an import cannot borrow the id of a generated profile
 * while pointing somewhere else. `\u0000` cannot appear in a JSON string, so
 * the join cannot be forged by choosing a value that looks like a separator.
 */
function profileFingerprint(p: {
	id: string
	kind: string
	command?: string
	args?: string[]
}): string {
	return [p.id, p.kind, p.command ?? '', (p.args ?? []).join('\u0001')].join(
		'\u0000',
	)
}

/** Merge unknown JSON onto defaults and validate (for import). */
export function parseImportedSettings(raw: unknown): AppSettings {
	const {settings, rejected} = parseSettingsLenient(raw)
	for (const p of stripProfileCommands(settings)) rejected.add(p)
	warnRejected('import', rejected)
	return settings
}

/**
 * Merge an imported profiles-only file into existing settings.
 * Same command-strip trust rule as full settings import.
 */
export function mergeImportedProfiles(
	current: AppSettings,
	raw: unknown,
): {settings: AppSettings; rejected: string[]} {
	const rejected: string[] = []
	const root =
		raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : null
	const list = Array.isArray(root?.profiles)
		? root.profiles
		: Array.isArray(
					(root?.terminal as {profiles?: unknown} | undefined)?.profiles,
			  )
			? (root!.terminal as {profiles: unknown[]}).profiles
			: null
	if (!list) {
		rejected.push('profiles')
		return {settings: current, rejected}
	}
	const draft = {
		...current,
		terminal: {
			...current.terminal,
			profiles: list as AppSettings['terminal']['profiles'],
		},
	}
	const {settings, rejected: parseRejected} = parseSettingsLenient(draft)
	for (const p of parseRejected) rejected.push(p)
	for (const p of stripProfileCommands(settings)) rejected.push(p)
	warnRejected('import', new Set(rejected))
	return {settings, rejected}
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

export function loadSession(): SessionState | null {
	try {
		if (!fs.existsSync(sessionFile())) return null
		const raw = JSON.parse(fs.readFileSync(sessionFile(), 'utf-8')) as {
			tabs?: unknown
		}
		if (!raw || !Array.isArray(raw.tabs)) return null
		const tabs = raw.tabs.filter(isValidSessionTab).map(t => {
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
				pinned: rec.pinned === true,
				color: typeof rec.color === 'string' ? rec.color : undefined,
				root: rec.root,
			}
		})
		if (tabs.length === 0) return null
		return {version: 1, tabs}
	} catch {
		return null
	}
}

export function saveSession(next: SessionState): void {
	try {
		if (!fs.existsSync(settingsDir()))
			fs.mkdirSync(settingsDir(), {recursive: true})
		const tabs = Array.isArray(next?.tabs)
			? next.tabs.filter(isValidSessionTab).map(t => {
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
			: []
		fs.writeFileSync(sessionFile(), JSON.stringify({version: 1, tabs}))
	} catch {
		/* session persistence is best-effort */
	}
}
