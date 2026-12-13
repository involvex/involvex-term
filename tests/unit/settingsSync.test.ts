import {afterEach, beforeEach, describe, expect, it} from 'bun:test'
import fs from 'node:fs'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {defaultSettings, setSettingsHome} from '../../electron/settingsStore.ts'
import {
	extractPortable,
	GithubApiError,
	githubErrorMessage,
	hasExplicitClientId,
	mergePortable,
	validateToken,
	type SyncState,
} from '../../electron/settingsSync.ts'
import {
	exportShellMemoryPortable,
	importShellMemoryPortable,
	listClipboardRing,
	recordClipboard,
	recordRecentCommand,
	recordRecentDir,
	resetShellMemoryForTests,
} from '../../electron/shellMemory.ts'

const realFetch = globalThis.fetch
const realClientIdEnv = process.env.INVOLVEX_GITHUB_CLIENT_ID

afterEach(() => {
	globalThis.fetch = realFetch
	if (realClientIdEnv === undefined)
		delete process.env.INVOLVEX_GITHUB_CLIENT_ID
	else process.env.INVOLVEX_GITHUB_CLIENT_ID = realClientIdEnv
})

function syncState(over: Partial<SyncState> = {}): SyncState {
	return {localUpdatedAt: 0, ...over}
}

describe('githubErrorMessage', () => {
	it('maps 401 Bad credentials to a re-login action', () => {
		const msg = githubErrorMessage(401, 'Bad credentials', 'update gist')
		expect(msg).toContain('Bad credentials')
		expect(msg).toContain('update gist')
		expect(msg).toContain('Unlink and Sign in again')
	})

	it('maps 404 on gist reads to a recreate hint', () => {
		const msg = githubErrorMessage(404, 'Not Found', 'read gist')
		expect(msg).toContain('deleted')
		expect(msg).toContain('Push again')
	})

	it('keeps status context for other failures', () => {
		const msg = githubErrorMessage(422, 'Validation Failed', 'create gist')
		expect(msg).toContain('HTTP 422')
		expect(msg).toContain('create gist')
	})
})

describe('GithubApiError', () => {
	it('carries status and operation', () => {
		const err = new GithubApiError('nope', 'update gist', 401)
		expect(err.status).toBe(401)
		expect(err.operation).toBe('update gist')
		expect(err).toBeInstanceOf(Error)
	})
})

describe('validateToken', () => {
	it('reports valid with the GitHub login', async () => {
		globalThis.fetch = (async () =>
			new Response(JSON.stringify({login: 'involvex'}), {status: 200})) as never
		const result = await validateToken('good-token')
		expect(result.state).toBe('valid')
		expect(result.login).toBe('involvex')
	})

	it('reports invalid on 401 Bad credentials', async () => {
		globalThis.fetch = (async () =>
			new Response(JSON.stringify({message: 'Bad credentials'}), {
				status: 401,
			})) as never
		const result = await validateToken('dead-token')
		expect(result.state).toBe('invalid')
	})

	it('reports unknown when GitHub is unreachable', async () => {
		globalThis.fetch = (async () => {
			throw new TypeError('fetch failed')
		}) as never
		const result = await validateToken('some-token')
		expect(result.state).toBe('unknown')
	})
})

describe('portable shell memory (FEAT-031)', () => {
	const scratchDirs: string[] = []

	beforeEach(() => {
		const home = fs.mkdtempSync(path.join(tmpdir(), 'ivx-sync-portable-'))
		scratchDirs.push(home)
		setSettingsHome(home)
		resetShellMemoryForTests()
	})

	afterEach(() => {
		setSettingsHome(null)
		resetShellMemoryForTests()
		while (scratchDirs.length) {
			fs.rmSync(scratchDirs.pop()!, {recursive: true, force: true})
		}
	})

	it('omits shellMemory from gist payload when opt-in is off', () => {
		const home = scratchDirs[scratchDirs.length - 1]!
		const dir = path.join(home, 'demo')
		fs.mkdirSync(dir, {recursive: true})
		recordRecentDir(dir)
		recordRecentCommand('bun test')
		const settings = defaultSettings()
		const portable = extractPortable(settings)
		expect(portable.sync?.includeShellMemory).toBe(false)
		expect(portable.shellMemory).toBeUndefined()
		expect('clipboardRing' in (portable as object)).toBe(false)
	})

	it('includes dirs/commands only when opt-in is on', () => {
		const home = scratchDirs[scratchDirs.length - 1]!
		const dir = path.join(home, 'demo')
		fs.mkdirSync(dir, {recursive: true})
		recordRecentDir(dir)
		recordRecentCommand('bun test')
		const settings = {
			...defaultSettings(),
			sync: {includeShellMemory: true},
		}
		const portable = extractPortable(settings)
		expect(portable.sync?.includeShellMemory).toBe(true)
		expect(portable.shellMemory?.recentDirs).toContain(dir)
		expect(portable.shellMemory?.recentCommands).toContain('bun test')
		expect(
			portable.shellMemory && 'clipboardRing' in portable.shellMemory,
		).toBe(false)
	})

	it('mergePortable carries the sync opt-in flag', () => {
		const local = defaultSettings()
		const portable = extractPortable(
			{...local, sync: {includeShellMemory: true}},
			123,
		)
		const merged = mergePortable(local, portable)
		expect(merged.sync.includeShellMemory).toBe(true)
	})

	it('importShellMemoryPortable ignores clipboard fields on gist payload', () => {
		const home = scratchDirs[scratchDirs.length - 1]!
		const dir = path.join(home, 'imported')
		fs.mkdirSync(dir, {recursive: true})
		recordClipboard('local-only')
		importShellMemoryPortable({
			recentDirs: [dir],
			recentCommands: ['ls'],
			...{clipboardRing: ['secret']},
		} as ReturnType<typeof exportShellMemoryPortable>)
		expect(exportShellMemoryPortable().recentDirs).toEqual([dir])
		expect(listClipboardRing()).toEqual(['local-only'])
	})
})

describe('hasExplicitClientId', () => {
	it('is false on a fresh install, so the Settings client-ID field shows', () => {
		// This is the regression: getSyncStatus used to report
		// Boolean(resolveClientId(s)), which is always true because resolve falls
		// back to the shipped default. That made the field in SettingsModal
		// unreachable, so a self-hoster could never supply their own OAuth app.
		delete process.env.INVOLVEX_GITHUB_CLIENT_ID
		expect(hasExplicitClientId(syncState())).toBe(false)
	})

	it('is true once a client id has been stored', () => {
		delete process.env.INVOLVEX_GITHUB_CLIENT_ID
		expect(hasExplicitClientId(syncState({clientId: 'Iv23abcdef'}))).toBe(true)
	})

	it('is true when the environment supplies one', () => {
		process.env.INVOLVEX_GITHUB_CLIENT_ID = 'Iv23fromenv'
		expect(hasExplicitClientId(syncState())).toBe(true)
	})

	it('ignores whitespace-only values in either source', () => {
		delete process.env.INVOLVEX_GITHUB_CLIENT_ID
		expect(hasExplicitClientId(syncState({clientId: '   '}))).toBe(false)
		process.env.INVOLVEX_GITHUB_CLIENT_ID = '  '
		expect(hasExplicitClientId(syncState())).toBe(false)
	})
})
