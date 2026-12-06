import fs from 'node:fs'
import path from 'node:path'
import {simpleGit} from 'simple-git'
import type {GitStatus} from './types.js'

const cache = new Map<string, {at: number; status: GitStatus}>()
/** Cache repo-root lookups: findRepoRoot does sync fs walks on every call. */
const repoRootCache = new Map<string, {at: number; root: string | null}>()
/** Cache remote URLs per repo root + remote name (FEAT-019). */
const remoteUrlCache = new Map<string, {at: number; url: string | null}>()
const REPO_ROOT_TTL_MS = 5000
/** Same window as repo-root cache — remote URLs change rarely. */
export const REMOTE_URL_TTL_MS = 5000
const STATUS_TTL_MS = 1500
const CACHE_MAX = 200

function pruneMap<V>(map: Map<string, V>, max: number): void {
	if (map.size <= max) return
	const excess = map.size - max
	let i = 0
	for (const key of map.keys()) {
		map.delete(key)
		if (++i >= excess) break
	}
}

function cachedRepoRoot(dir: string): string | null | undefined {
	const hit = repoRootCache.get(dir)
	if (hit && Date.now() - hit.at < REPO_ROOT_TTL_MS) return hit.root
	return undefined
}

export function findRepoRoot(start: string): string | null {
	let dir = start
	for (let i = 0; i < 12; i++) {
		try {
			if (fs.existsSync(path.join(dir, '.git'))) return dir
		} catch {
			/* noop */
		}
		const parent = path.dirname(dir)
		if (parent === dir) return null
		dir = parent
	}
	return null
}

export interface GitStatusOptions {
	/** When true, also fetch stash count + ahead/behind (2 extra spawns). */
	details?: boolean
}

export async function getGitStatus(
	cwd: string,
	opts?: GitStatusOptions,
): Promise<GitStatus> {
	const wantDetails = opts?.details === true
	const empty: GitStatus = {
		cwd,
		repoRoot: null,
		branch: '',
		isDirty: false,
		staged: 0,
		unstaged: 0,
		untracked: 0,
		ahead: 0,
		behind: 0,
		stashCount: 0,
		syncKnown: false,
	}
	let dir = cwd
	try {
		if (!fs.existsSync(dir)) return empty
		const st = fs.statSync(dir)
		if (!st.isDirectory()) dir = path.dirname(dir)
	} catch {
		return empty
	}
	let root = cachedRepoRoot(dir)
	if (root === undefined) {
		root = findRepoRoot(dir)
		repoRootCache.set(dir, {at: Date.now(), root})
		pruneMap(repoRootCache, CACHE_MAX)
	}
	if (!root) return {...empty, cwd: dir}

	const cached = cache.get(root)
	// Details callers bypass the fast-path cache: it holds no stash /
	// ahead-behind, and returning it would silently drop them (this is
	// what getGitDetails relies on after its priming getGitStatus call).
	if (cached && !wantDetails && Date.now() - cached.at < STATUS_TTL_MS)
		return {...cached.status, cwd: dir}

	try {
		const git = simpleGit(root)
		// Fast path: a single `git status` spawn. Branch comes from
		// status.current — the old extra `revparse` spawn was redundant.
		// Stash + ahead/behind cost 2 more spawns; fetch them only when
		// the caller explicitly asked (footer menu open).
		const status = await git.status()
		let ahead = 0
		let behind = 0
		let stashCount = 0
		if (wantDetails) {
			const [stash, rev] = await Promise.all([
				git.stashList().catch(() => ({all: [] as unknown[]})),
				git
					.raw(['rev-list', '--left-right', '--count', '@{upstream}...HEAD'])
					.catch(() => ''),
			])
			stashCount = (stash?.all?.length ?? 0) as number
			try {
				const m = rev.trim().split(/\s+/).map(Number)
				if (m.length === 2 && m.every(n => Number.isFinite(n))) {
					behind = m[0] ?? 0
					ahead = m[1] ?? 0
				}
			} catch {
				/* no upstream */
			}
		}

		const staged = status.staged.length
		const unstaged =
			status.modified.length + status.deleted.length + status.conflicted.length
		const untracked = status.not_added.length
		const result: GitStatus = {
			cwd: dir,
			repoRoot: root,
			branch: status.current || '',
			isDirty: staged + unstaged + untracked > 0,
			staged,
			unstaged,
			untracked,
			ahead,
			behind,
			stashCount,
			syncKnown: wantDetails,
		}
		// Cache both fast and detailed results (TTL is 1.5s; ahead/behind
		// staleness is bounded by it either way).
		cache.set(root, {at: Date.now(), status: {...result}})
		pruneMap(cache, CACHE_MAX)
		return result
	} catch {
		return {...empty, cwd: dir, repoRoot: root}
	}
}

/**
 * Enrich a fast-path status with stash + ahead/behind for the footer menu.
 * Single choke point so the per-prompt hot path never pays for these.
 */
export async function getGitDetails(cwd: string): Promise<GitStatus> {
	const base = await getGitStatus(cwd)
	if (!base.repoRoot) return base
	try {
		const detailed = await getGitStatus(cwd, {details: true})
		return {...detailed, cwd: base.cwd}
	} catch {
		return base
	}
}

export function invalidateGitCache(repoRoot?: string): void {
	if (repoRoot) {
		cache.delete(repoRoot)
		const prefix = `${repoRoot}\0`
		for (const key of [...remoteUrlCache.keys()]) {
			if (key.startsWith(prefix)) remoteUrlCache.delete(key)
		}
	} else {
		cache.clear()
		remoteUrlCache.clear()
	}
}

function remoteUrlCacheKey(repoRoot: string, remote: string): string {
	return `${repoRoot}\0${remote}`
}

/** Actual git spawn(s) for a remote URL. Separated so tests can stub it. */
export async function lookupRemoteUrl(
	root: string,
	remote: string,
): Promise<string | null> {
	try {
		const git = simpleGit(root)
		const raw = await git.remote(['get-url', remote])
		const url = typeof raw === 'string' ? raw.trim() : ''
		return url || null
	} catch {
		try {
			const git = simpleGit(root)
			const remotes = await git.getRemotes(true)
			const hit =
				remotes.find(r => r.name === remote) ??
				remotes.find(r => r.name === 'origin') ??
				remotes[0]
			return hit?.refs?.fetch || hit?.refs?.push || null
		} catch {
			return null
		}
	}
}

export type GetRemoteUrlDeps = {
	lookup?: (root: string, remote: string) => Promise<string | null>
	now?: () => number
}

export interface BranchList {
	current: string
	local: string[]
	remote: string[]
}

function resolveRepo(cwd: string): string | null {
	try {
		if (!fs.existsSync(cwd)) return null
		const st = fs.statSync(cwd)
		const dir = st.isDirectory() ? cwd : path.dirname(cwd)
		const hit = cachedRepoRoot(dir)
		if (hit !== undefined) return hit
		const root = findRepoRoot(dir)
		repoRootCache.set(dir, {at: Date.now(), root})
		return root
	} catch {
		return null
	}
}

export async function listBranches(cwd: string): Promise<BranchList> {
	const root = resolveRepo(cwd)
	if (!root) return {current: '', local: [], remote: []}
	try {
		const git = simpleGit(root)
		const summary = await git.branch(['-a', '--no-color'])
		const current = summary.current || ''
		const local: string[] = []
		const remote: string[] = []
		for (const name of Object.keys(summary.branches)) {
			if (name === 'HEAD' || name.includes('HEAD')) continue
			if (name.startsWith('remotes/')) {
				const short = name.replace(/^remotes\//, '')
				// skip remote HEAD pointers
				if (short.endsWith('/HEAD') || short.includes('/HEAD')) continue
				remote.push(short)
			} else {
				local.push(name)
			}
		}
		local.sort((a, b) => a.localeCompare(b))
		remote.sort((a, b) => a.localeCompare(b))
		return {current, local, remote}
	} catch {
		return {current: '', local: [], remote: []}
	}
}

export async function checkoutBranch(
	cwd: string,
	branch: string,
): Promise<{ok: boolean; error?: string; branch?: string}> {
	const root = resolveRepo(cwd)
	if (!root) return {ok: false, error: 'Not a git repository'}
	let ref = branch.trim().replace(/^remotes\//, '')
	if (!ref) return {ok: false, error: 'Empty branch'}
	try {
		const git = simpleGit(root)
		const locals = await git.branchLocal()
		// origin/feature → create local tracking branch when missing
		if (ref.includes('/') && !locals.branches[ref]) {
			const slash = ref.indexOf('/')
			const remote = ref.slice(0, slash)
			const name = ref.slice(slash + 1)
			if (name && !locals.branches[name]) {
				await git.checkout(['-b', name, '--track', `${remote}/${name}`])
				invalidateGitCache(root)
				return {ok: true, branch: name}
			}
			if (name && locals.branches[name]) ref = name
		}
		await git.checkout(ref)
		invalidateGitCache(root)
		return {ok: true, branch: ref}
	} catch (e) {
		return {ok: false, error: e instanceof Error ? e.message : String(e)}
	}
}

export async function getRemoteUrl(
	cwd: string,
	remote = 'origin',
	deps: GetRemoteUrlDeps = {},
): Promise<string | null> {
	const root = resolveRepo(cwd)
	if (!root) return null
	const key = remoteUrlCacheKey(root, remote)
	const now = deps.now?.() ?? Date.now()
	const hit = remoteUrlCache.get(key)
	if (hit && now - hit.at < REMOTE_URL_TTL_MS) return hit.url

	const lookup = deps.lookup ?? lookupRemoteUrl
	const url = await lookup(root, remote)
	remoteUrlCache.set(key, {at: now, url})
	pruneMap(remoteUrlCache, CACHE_MAX)
	return url
}

export type GitActionResult = {ok: boolean; error?: string}

function gitErr(e: unknown): string {
	return e instanceof Error ? e.message : String(e)
}

/** Fetch from the configured upstream remote (default: origin). */
export async function fetchRemote(cwd: string): Promise<GitActionResult> {
	const root = resolveRepo(cwd)
	if (!root) return {ok: false, error: 'Not a git repository'}
	try {
		const git = simpleGit(root)
		await git.fetch()
		invalidateGitCache(root)
		return {ok: true}
	} catch (e) {
		return {ok: false, error: gitErr(e)}
	}
}

/** Fast-forward-only pull of the current branch. */
export async function pullFfOnly(cwd: string): Promise<GitActionResult> {
	const root = resolveRepo(cwd)
	if (!root) return {ok: false, error: 'Not a git repository'}
	try {
		const git = simpleGit(root)
		await git.pull(['--ff-only'])
		invalidateGitCache(root)
		return {ok: true}
	} catch (e) {
		return {ok: false, error: gitErr(e)}
	}
}

/** Push the current branch (never --force). */
export async function pushCurrent(cwd: string): Promise<GitActionResult> {
	const root = resolveRepo(cwd)
	if (!root) return {ok: false, error: 'Not a git repository'}
	try {
		const git = simpleGit(root)
		await git.push()
		invalidateGitCache(root)
		return {ok: true}
	} catch (e) {
		return {ok: false, error: gitErr(e)}
	}
}

/** Stash tracked (+ untracked) changes. */
export async function stashPush(cwd: string): Promise<GitActionResult> {
	const root = resolveRepo(cwd)
	if (!root) return {ok: false, error: 'Not a git repository'}
	try {
		const git = simpleGit(root)
		await git.stash(['push', '-u', '-m', 'involvex-term'])
		invalidateGitCache(root)
		return {ok: true}
	} catch (e) {
		return {ok: false, error: gitErr(e)}
	}
}

/** Apply and drop the most recent stash. */
export async function stashPop(cwd: string): Promise<GitActionResult> {
	const root = resolveRepo(cwd)
	if (!root) return {ok: false, error: 'Not a git repository'}
	try {
		const git = simpleGit(root)
		await git.stash(['pop'])
		invalidateGitCache(root)
		return {ok: true}
	} catch (e) {
		return {ok: false, error: gitErr(e)}
	}
}

export type GitChangeKind = 'staged' | 'unstaged' | 'untracked'

export interface GitChangeEntry {
	path: string
	/** Short status letter from name-status (A/M/D/R/…), or '?' for untracked. */
	status: string
	kind: GitChangeKind
}

export interface GitChanges {
	staged: GitChangeEntry[]
	unstaged: GitChangeEntry[]
	untracked: GitChangeEntry[]
}

/** Parse `git diff --name-status` output. Exported for unit tests. */
export function parseNameStatus(
	raw: string,
	kind: Exclude<GitChangeKind, 'untracked'>,
): GitChangeEntry[] {
	const out: GitChangeEntry[] = []
	for (const line of raw.split('\n')) {
		const trimmed = line.trimEnd()
		if (!trimmed) continue
		// name-status: "M\tpath" or "R100\told\tnew"
		const parts = trimmed.split('\t')
		const code = (parts[0] ?? '').replace(/\d+$/, '').trim() || 'M'
		const filePath = parts.length >= 3 ? (parts[2] ?? parts[1]) : parts[1]
		if (!filePath) continue
		out.push({path: filePath, status: code.charAt(0) || 'M', kind})
	}
	return out
}

/** Read-only working-tree change list for the footer Changes view. */
export async function listChanges(cwd: string): Promise<GitChanges> {
	const empty: GitChanges = {staged: [], unstaged: [], untracked: []}
	const root = resolveRepo(cwd)
	if (!root) return empty
	try {
		const git = simpleGit(root)
		const [stagedRaw, unstagedRaw, untrackedRaw] = await Promise.all([
			git.raw(['diff', '--cached', '--name-status']).catch(() => ''),
			git.raw(['diff', '--name-status']).catch(() => ''),
			git.raw(['ls-files', '--others', '--exclude-standard']).catch(() => ''),
		])
		const staged = parseNameStatus(stagedRaw, 'staged')
		const unstaged = parseNameStatus(unstagedRaw, 'unstaged')
		const untracked = untrackedRaw
			.split('\n')
			.map(s => s.trim())
			.filter(Boolean)
			.map(p => ({path: p, status: '?', kind: 'untracked' as const}))
		return {staged, unstaged, untracked}
	} catch {
		return empty
	}
}

export interface GitCommitEntry {
	hash: string
	subject: string
}

/** Parse `git log --oneline` output. Exported for unit tests. */
export function parseOnelineLog(raw: string): GitCommitEntry[] {
	const out: GitCommitEntry[] = []
	for (const line of raw.split('\n')) {
		const trimmed = line.trimEnd()
		if (!trimmed) continue
		const m = /^([0-9a-f]+)\s+(.*)$/i.exec(trimmed)
		if (!m) continue
		out.push({hash: m[1]!, subject: m[2] ?? ''})
	}
	return out
}

/**
 * Last N commits for the footer Recent commits view (read-only).
 * Spawn only when the menu subview opens — not on the status hot path.
 */
export async function listRecentCommits(
	cwd: string,
	limit = 5,
): Promise<GitCommitEntry[]> {
	const root = resolveRepo(cwd)
	if (!root) return []
	const n = Math.max(1, Math.min(50, Math.floor(limit) || 5))
	try {
		const git = simpleGit(root)
		const raw = await git.raw(['log', `-n`, String(n), '--oneline'])
		return parseOnelineLog(typeof raw === 'string' ? raw : '').slice(0, n)
	} catch {
		return []
	}
}

/** Soft caps for FEAT-028 read-only diff preview (keep the modal snappy). */
export const DIFF_MAX_CHARS = 100_000
export const DIFF_MAX_LINES = 2_000

export interface FileDiffResult {
	path: string
	kind: GitChangeKind
	text: string
	truncated: boolean
	binary: boolean
	empty: boolean
	error?: string
}

/**
 * Resolve a git name-status relative path under the repo root.
 * Rejects absolute paths, NUL, and `..` traversal. Exported for tests.
 */
export function resolveRepoRelativePath(
	repoRoot: string,
	relPath: string,
): string | null {
	if (!relPath || relPath.includes('\0')) return null
	const trimmed = relPath.trim()
	if (!trimmed || path.isAbsolute(trimmed)) return null
	// Normalize separators then reject any `..` segment.
	const parts = trimmed.split(/[/\\]+/).filter(p => p && p !== '.')
	if (parts.length === 0 || parts.some(p => p === '..')) return null
	const abs = path.resolve(repoRoot, ...parts)
	const root = path.resolve(repoRoot)
	const rootPrefix = root.endsWith(path.sep) ? root : root + path.sep
	if (abs !== root && !abs.startsWith(rootPrefix)) return null
	return abs
}

/** Cap / classify raw `git diff` text. Exported for unit tests. */
export function capDiffText(raw: string): {
	text: string
	truncated: boolean
	binary: boolean
	empty: boolean
} {
	if (!raw || !raw.trim()) {
		return {text: '', truncated: false, binary: false, empty: true}
	}
	if (raw.includes('\0') || /Binary files .+ differ/i.test(raw)) {
		return {text: '', truncated: false, binary: true, empty: false}
	}
	let text = raw
	let truncated = false
	const lines = text.split('\n')
	if (lines.length > DIFF_MAX_LINES) {
		text = lines.slice(0, DIFF_MAX_LINES).join('\n')
		truncated = true
	}
	if (text.length > DIFF_MAX_CHARS) {
		text = text.slice(0, DIFF_MAX_CHARS)
		truncated = true
	}
	return {text, truncated, binary: false, empty: false}
}

function relPathForGit(repoRoot: string, absPath: string): string {
	return path.relative(repoRoot, absPath).split(path.sep).join('/')
}

/**
 * Read-only per-file diff for the footer Changes preview (FEAT-028).
 * Staged → `git diff --cached`; unstaged → `git diff`; untracked →
 * `git diff --no-index` against `/dev/null` (Git for Windows accepts it).
 */
export async function fileDiff(
	cwd: string,
	filePath: string,
	kind: GitChangeKind,
): Promise<FileDiffResult> {
	const base: FileDiffResult = {
		path: filePath,
		kind,
		text: '',
		truncated: false,
		binary: false,
		empty: true,
	}
	const root = resolveRepo(cwd)
	if (!root) return {...base, empty: false, error: 'Not a git repository'}
	const abs = resolveRepoRelativePath(root, filePath)
	if (!abs) return {...base, empty: false, error: 'Invalid path'}
	const rel = relPathForGit(root, abs)

	try {
		const git = simpleGit(root)
		let raw: string
		if (kind === 'staged') {
			raw = await git.raw(['diff', '--cached', '--', rel])
		} else if (kind === 'unstaged') {
			raw = await git.raw(['diff', '--', rel])
		} else {
			raw = await git.raw(['diff', '--no-index', '--', '/dev/null', rel])
		}
		const capped = capDiffText(typeof raw === 'string' ? raw : '')
		return {path: filePath, kind, ...capped}
	} catch (e) {
		// `git diff` / `--no-index` may exit 1 when differences exist; simple-git
		// usually still resolves, but recover stdout from the error if present.
		const err = e as {
			exitCode?: number
			stdOut?: string
			stdout?: string
			message?: string
		}
		const recovered =
			typeof err.stdOut === 'string'
				? err.stdOut
				: typeof err.stdout === 'string'
					? err.stdout
					: ''
		if ((err.exitCode === 1 || recovered) && recovered) {
			const capped = capDiffText(recovered)
			return {path: filePath, kind, ...capped}
		}
		return {
			...base,
			empty: false,
			error: gitErr(e) || 'Failed to read diff',
		}
	}
}
