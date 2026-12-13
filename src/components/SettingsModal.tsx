import {useEffect, useMemo, useRef, useState, type DragEvent} from 'react'
import {defaultAgentTools} from '../lib/agents'
import {trapFocus} from '../lib/focusTrap'
import {envToText, textToEnv} from '../lib/profileEnv'
import {
	REJECTED_PATH_PREVIEW,
	rejectedBannerKey,
	rejectedCountFor,
	shouldShowRejectedBanner,
} from '../lib/rejectedBanner'
import {THEME_PRESETS} from '../lib/themePresets'
import {
	termApi,
	type AppSettings,
	type CommandSnippet,
	type CursorStyle,
	type QuickCommand,
	type ShellProfile,
	type SyncStatus,
	type SyncValidation,
} from '../types'

const PROFILE_KINDS: ShellProfile['kind'][] = [
	'pwsh',
	'powershell',
	'cmd',
	'wsl',
	'custom',
]

const FOOTER_MODULES: Array<{id: string; label: string}> = [
	{id: 'git', label: 'Git'},
	{id: 'opencode', label: 'Agent'},
	{id: 'sys', label: 'PC stats'},
	{id: 'cwd', label: 'Path (CWD)'},
]

interface Props {
	settings: AppSettings
	/**
	 * Dotted settings.json paths that failed validation and reset to defaults.
	 * A capped sample — a file can contain an unbounded number of bad values.
	 */
	rejected?: string[]
	/** True count of rejected paths, which may exceed `rejected.length`. */
	rejectedTotal?: number
	onChange: (next: AppSettings) => void
	onClose: () => void
	/** Short status messages (import/export/update) stay in-theme instead of alert(). */
	onToast?: (msg: string, ms?: number) => void
}

const HOTKEY_ACTIONS: Array<{id: string; label: string}> = [
	{id: 'new-tab', label: 'New tab'},
	{id: 'close-tab', label: 'Close tab'},
	{id: 'next-tab', label: 'Next tab'},
	{id: 'prev-tab', label: 'Previous tab'},
	{id: 'duplicate-tab', label: 'Duplicate tab'},
	{id: 'settings', label: 'Open settings'},
	{id: 'find', label: 'Find in terminal'},
	{id: 'palette', label: 'Command palette'},
	{id: 'opencode', label: 'Open agent'},
	{id: 'split-pane', label: 'Split pane (horizontal)'},
	{id: 'split-pane-vertical', label: 'Split pane (vertical)'},
	{id: 'close-pane', label: 'Close pane'},
	{id: 'zoom-in', label: 'Zoom in'},
	{id: 'zoom-out', label: 'Zoom out'},
	{id: 'zoom-reset', label: 'Zoom reset'},
	{id: 'clear-buffer', label: 'Clear buffer'},
	{id: 'paste-history', label: 'Paste from clipboard history'},
	{id: 'mark-prompt', label: 'Mark prompt'},
	{id: 'prev-mark', label: 'Previous mark'},
	{id: 'next-mark', label: 'Next mark'},
	{id: 'check-updates', label: 'Check for updates'},
	{id: 'toggle-app', label: 'Toggle app visibility'},
]

function formatPressed(e: KeyboardEvent): string | null {
	if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return null
	const parts: string[] = []
	if (e.ctrlKey) parts.push('Ctrl')
	if (e.altKey) parts.push('Alt')
	if (e.shiftKey) parts.push('Shift')
	if (e.metaKey) parts.push('Meta')
	let k = e.key
	if (k === ' ') k = 'Space'
	else if (k.length === 1) k = k.toUpperCase()
	else k = k[0].toUpperCase() + k.slice(1)
	parts.push(k)
	return parts.join('+')
}

/** Text input + "Record" button that captures the next pressed combo. */
export function HotkeyInput({
	value,
	onChange,
	ariaLabel,
}: {
	value: string
	onChange: (v: string) => void
	ariaLabel: string
}) {
	const [recording, setRecording] = useState(false)

	useEffect(() => {
		if (!recording) return
		const handler = (e: KeyboardEvent) => {
			// Capture phase + stop: App's window shortcuts and xterm must not fire.
			e.preventDefault()
			e.stopPropagation()
			if (e.key === 'Escape') {
				setRecording(false)
				return
			}
			const combo = formatPressed(e)
			if (!combo) return // modifier-only, keep waiting
			onChange(combo)
			setRecording(false)
		}
		window.addEventListener('keydown', handler, true)
		return () => window.removeEventListener('keydown', handler, true)
	}, [recording, onChange])

	return (
		<span className="hotkey-row">
			<input
				type="text"
				value={value}
				aria-label={ariaLabel}
				onChange={e => onChange(e.target.value)}
			/>
			<button
				type="button"
				className={recording ? 'recording' : ''}
				onClick={() => setRecording(r => !r)}
				title="Record a key combination (Esc cancels)"
			>
				{recording ? 'Press keys…' : 'Record'}
			</button>
		</span>
	)
}

function formatSyncTime(ms?: number): string {
	if (!ms) return 'never'
	try {
		return new Date(ms).toLocaleString()
	} catch {
		return 'never'
	}
}

function SyncSection({
	settings,
	onSyncPrefChange,
	onSettingsPulled,
}: {
	settings: AppSettings
	onSyncPrefChange: (
		patch: Pick<AppSettings['sync'], 'includeShellMemory'>,
	) => void
	onSettingsPulled: (s: AppSettings) => void
}) {
	const api = termApi()
	const [status, setStatus] = useState<SyncStatus | null>(null)
	const [validation, setValidation] = useState<SyncValidation | null>(null)
	const [clientIdDraft, setClientIdDraft] = useState('')
	const [busy, setBusy] = useState(false)
	const [message, setMessage] = useState<string | null>(null)
	const [device, setDevice] = useState<{
		userCode: string
		verificationUri: string
	} | null>(null)

	useEffect(() => {
		let cancelled = false
		void api?.syncStatus().then(s => {
			if (cancelled) return
			setStatus(s)
			if (s.linked) {
				void api
					?.syncValidate()
					.then(v => {
						if (!cancelled) setValidation(v)
					})
					.catch(() => {
						if (!cancelled) setValidation({state: 'unknown'})
					})
			} else {
				setValidation(null)
			}
		})
		return () => {
			cancelled = true
		}
	}, [api])

	const refresh = () => {
		void api?.syncStatus().then(s => {
			setStatus(s)
			if (!s.linked) {
				setValidation(null)
				return
			}
			void api
				?.syncValidate()
				.then(v => setValidation(v))
				.catch(() => setValidation({state: 'unknown'}))
		})
	}

	const run = async (fn: () => Promise<void>) => {
		setBusy(true)
		setMessage(null)
		try {
			await fn()
		} finally {
			setBusy(false)
			refresh()
		}
	}

	return (
		<section>
			<h3>Settings sync (GitHub Gist)</h3>
			<p className="footer-dim">
				Syncs theme, hotkeys, snippets, and other portable prefs via a private
				gist. Window size, start directory, custom shell paths, and clipboard
				history stay local unless you opt in below.
			</p>
			{status && (
				<p className="footer-dim">
					{status.linked
						? `Signed in as ${status.login || 'GitHub'} · last sync ${formatSyncTime(status.lastSyncedAt)}${status.gistId ? '' : ' · push to create gist'}`
						: 'Not linked'}
					{status.gistUrl ? (
						<>
							{' '}
							·{' '}
							<button
								type="button"
								className="settings-btn"
								onClick={() => void api?.openExternal(status.gistUrl!)}
							>
								Open gist
							</button>
						</>
					) : null}
				</p>
			)}
			{status?.linked && validation?.state === 'invalid' && (
				<p className="footer-dim">
					Stored GitHub token was rejected — Push/Pull will fail. Unlink and
					Sign in again to restore sync.
				</p>
			)}
			{status?.linked && validation?.state === 'unknown' && (
				<p className="footer-dim">
					Couldn&apos;t reach GitHub to check the token — Push will verify it
					anyway.
				</p>
			)}
			{!status?.clientIdConfigured && !status?.linked && (
				<label className="wide">
					GitHub OAuth client ID (Device Flow){' '}
					<input
						type="text"
						value={clientIdDraft}
						placeholder="Iv23…"
						onChange={e => setClientIdDraft(e.target.value)}
					/>
					<button
						type="button"
						className="settings-btn"
						disabled={busy || !clientIdDraft.trim()}
						onClick={() =>
							void run(async () => {
								await api?.syncSetClientId(clientIdDraft.trim())
								setMessage('Client ID saved')
							})
						}
					>
						Save client ID
					</button>
				</label>
			)}
			{device && (
				<p>
					Enter code <strong>{device.userCode}</strong> at{' '}
					<code>{device.verificationUri}</code>
					{busy ? ' — waiting for authorization…' : ''}
				</p>
			)}
			{message && <p className="footer-dim">{message}</p>}
			<label>
				<input
					type="checkbox"
					checked={settings.sync?.includeShellMemory === true}
					disabled={busy}
					onChange={e =>
						onSyncPrefChange({includeShellMemory: e.target.checked})
					}
				/>{' '}
				Include recent directories and commands in gist sync (clipboard history
				never leaves this machine)
			</label>
			<div className="settings-btn-row">
				{!status?.linked ? (
					<button
						type="button"
						className="settings-btn"
						disabled={busy}
						onClick={() =>
							void run(async () => {
								const start = await api?.syncLoginStart()
								if (!start?.ok) {
									setMessage(start?.error || 'Login failed')
									return
								}
								setDevice({
									userCode: start.userCode!,
									verificationUri: start.verificationUri!,
								})
								const url =
									start.verificationUriComplete || start.verificationUri!
								await api?.openExternal(url)
								const finish = await api?.syncLoginFinish()
								setDevice(null)
								if (!finish?.ok) {
									setMessage(finish?.error || 'Login failed')
									return
								}
								setMessage(`Signed in as ${finish.status.login || 'GitHub'}`)
							})
						}
					>
						Sign in with GitHub…
					</button>
				) : (
					<>
						<button
							type="button"
							className="settings-btn"
							disabled={busy}
							onClick={() =>
								void run(async () => {
									let result = await api?.syncPush()
									if (result?.needsConfirm) {
										const ok = await api?.dialogConfirm({
											title: 'Overwrite remote settings?',
											message:
												'Remote gist is newer than this machine. Push anyway?',
											detail: result.remoteUpdatedAt
												? `Remote updated: ${formatSyncTime(result.remoteUpdatedAt)}`
												: undefined,
											buttons: ['Overwrite', 'Cancel'],
										})
										if (!ok) {
											setMessage('Push canceled')
											return
										}
										result = await api?.syncPush({force: true})
									}
									if (!result?.ok) {
										setMessage(result?.error || 'Push failed')
										return
									}
									setMessage('Pushed to gist')
								})
							}
						>
							Push
						</button>
						<button
							type="button"
							className="settings-btn"
							disabled={busy}
							onClick={() =>
								void run(async () => {
									const result = await api?.syncPull()
									if (!result?.ok) {
										setMessage(result?.error || 'Pull failed')
										return
									}
									if (result.settings) onSettingsPulled(result.settings)
									setMessage('Pulled from gist')
								})
							}
						>
							Pull
						</button>
						<button
							type="button"
							className="settings-btn"
							disabled={busy}
							onClick={() =>
								void run(async () => {
									await api?.syncLogout()
									setMessage('Unlinked')
								})
							}
						>
							Unlink
						</button>
					</>
				)}
				{device && (
					<button
						type="button"
						className="settings-btn"
						onClick={() => {
							void api?.syncLoginCancel()
							setDevice(null)
							setBusy(false)
							setMessage('Login canceled')
							refresh()
						}}
					>
						Cancel login
					</button>
				)}
			</div>
		</section>
	)
}

function ExplorerSection() {
	const api = termApi()
	const [status, setStatus] = useState<{
		supported: boolean
		installed: boolean
		exe: string | null
		modern: {installed: boolean; detail: string | null}
		modernError?: string | null
	} | null>(null)
	const [busy, setBusy] = useState(false)
	const [message, setMessage] = useState<string | null>(null)

	useEffect(() => {
		let cancelled = false
		void api
			?.contextMenu('status')
			.then(s => {
				if (!cancelled)
					setStatus({
						supported: s.supported,
						installed: s.installed,
						exe: s.exe,
						modern: {
							installed: s.modern?.installed ?? false,
							detail: s.modern?.detail ?? null,
						},
						modernError: s.modernError,
					})
			})
			.catch(() => {
				if (!cancelled)
					setStatus({
						supported: false,
						installed: false,
						exe: null,
						modern: {installed: false, detail: null},
					})
			})
		return () => {
			cancelled = true
		}
	}, [api])

	const run = async (action: 'install' | 'uninstall') => {
		setBusy(true)
		setMessage(null)
		try {
			const next = await api?.contextMenu(action)
			if (next) {
				setStatus({
					supported: next.supported,
					installed: next.installed,
					exe: next.exe,
					modern: {
						installed: next.modern?.installed ?? false,
						detail: next.modern?.detail ?? null,
					},
					modernError: next.modernError,
				})
				if (action === 'install') {
					setMessage(
						next.modern?.installed
							? 'Installed (classic + Win11 top-level)'
							: next.modernError
								? `Classic installed. Win11 top-level skipped: ${next.modernError}`
								: 'Classic installed',
					)
				} else {
					setMessage('Removed')
				}
			}
		} catch (e) {
			setMessage(e instanceof Error ? e.message : String(e))
		} finally {
			setBusy(false)
		}
	}

	return (
		<section>
			<h3>Windows Explorer context menu</h3>
			{status === null ? (
				<p className="footer-dim">Checking…</p>
			) : !status.supported ? (
				<p className="footer-dim">
					Available in packaged Windows builds. In dev or on other platforms use{' '}
					<code>involvex-term context-menu install</code>.
				</p>
			) : (
				<>
					<p className="footer-dim">
						{status.installed
							? 'Classic “Open in involvex-term” is registered for folders, folder backgrounds, and drives.'
							: 'Not registered. Adds “Open in involvex-term” for folders, folder backgrounds, and drives.'}
					</p>
					<p className="footer-dim">
						{status.modern.installed
							? 'Win11 top-level sparse package is registered.'
							: 'Win11 top-level menu needs the sparse MSIX (Developer Mode or a signed package). Classic still appears under “Show more options”.'}
					</p>
					{message && <p className="footer-dim">{message}</p>}
					<div className="settings-btn-row">
						{!status.installed ? (
							<button
								type="button"
								className="settings-btn"
								disabled={busy}
								onClick={() => void run('install')}
							>
								Install Explorer entry
							</button>
						) : (
							<button
								type="button"
								className="settings-btn"
								disabled={busy}
								onClick={() => void run('uninstall')}
							>
								Remove Explorer entry
							</button>
						)}
					</div>
				</>
			)}
		</section>
	)
}

const SETTINGS_TABS = [
	{id: 'appearance', label: 'Appearance'},
	{id: 'terminal', label: 'Terminal'},
	{id: 'hotkeys', label: 'Hotkeys'},
	{id: 'status', label: 'Status bar'},
	{id: 'window', label: 'Window'},
	{id: 'agent', label: 'Agent'},
	{id: 'plugins', label: 'Plugins'},
	{id: 'sync', label: 'Sync & data'},
] as const
type SettingsTabId = (typeof SETTINGS_TABS)[number]['id']

export default function SettingsModal({
	settings,
	rejected,
	rejectedTotal,
	onChange,
	onClose,
	onToast,
}: Props) {
	const [tab, setTab] = useState<SettingsTabId>('appearance')
	const dialogRef = useRef<HTMLDivElement>(null)
	const set = (patch: Partial<AppSettings>) => onChange({...settings, ...patch})

	useEffect(() => {
		const el = dialogRef.current
		if (!el) return
		return trapFocus(el)
	}, [])

	/** Replace profiles and retarget default/startup ids when a row is removed. */
	const setProfiles = (profiles: ShellProfile[]) => {
		if (profiles.length === 0) return
		let defaultProfileId = settings.terminal.defaultProfileId
		if (!profiles.some(p => p.id === defaultProfileId)) {
			defaultProfileId = profiles[0].id
		}
		let startupProfileId = settings.startup.profileId
		if (startupProfileId && !profiles.some(p => p.id === startupProfileId)) {
			startupProfileId = ''
		}
		set({
			terminal: {...settings.terminal, profiles, defaultProfileId},
			startup: {...settings.startup, profileId: startupProfileId},
		})
	}
	const [pluginStatus, setPluginStatus] = useState<{
		dir: string
		enabled: boolean
		loaded: Array<{
			name: string
			commands: string[]
			dir: string
			entry: string
		}>
		untrusted: Array<{name: string; dir: string; entry: string}>
		errors: Array<{name: string; error: string; dir?: string; entry?: string}>
	} | null>(null)
	/**
	 * Remembers which rejection list was dismissed rather than a boolean, so a
	 * different list re-shows the banner with no effect to reset it.
	 */
	const [dismissedKey, setDismissedKey] = useState<string | null>(null)
	/** Multi-line import notes — toast is too short for path lists. */
	const [notice, setNotice] = useState<string | null>(null)
	const rejectedFinding = useMemo(
		() => ({paths: rejected ?? [], total: rejectedTotal}),
		[rejected, rejectedTotal],
	)
	const rejectedPaths = rejectedFinding.paths
	const rejectedCount = rejectedCountFor(rejectedFinding)
	const rejectedKey = rejectedBannerKey(rejectedFinding)
	const showRejected = shouldShowRejectedBanner(rejectedFinding, dismissedKey)
	const dismissRejected = () => setDismissedKey(rejectedKey)

	useEffect(() => {
		const onKey = (e: KeyboardEvent) => {
			if (e.key !== 'Escape') return
			// Hotkey recorder captures Escape in the capture phase and stops
			// propagation; this bubble listener only runs when not recording.
			onClose()
		}
		window.addEventListener('keydown', onKey)
		return () => window.removeEventListener('keydown', onKey)
	}, [onClose])

	/** Shared by the two "Import settings…" buttons in the sync section. */
	const runImport = () => {
		void termApi()
			?.settingsImport()
			.then(r => {
				if (!r.ok) {
					if (r.error !== 'canceled')
						onToast?.(r.error || 'Import failed', 4000)
					return
				}
				if (r.settings) onChange(r.settings as AppSettings)
				// Imported anyway, but say what did not make it — otherwise the
				// user assumes the file applied in full.
				if (r.rejected?.length) {
					// A profile command is stripped on import for safety, not
					// because it was malformed, so it gets its own wording —
					// otherwise the message implies the user's own file was
					// broken and invites them to "fix" it.
					const stripped = r.rejected.filter(p =>
						p.startsWith('terminal.profiles['),
					)
					const invalid = r.rejected.filter(
						p => !p.startsWith('terminal.profiles['),
					)
					const lines: string[] = []
					if (stripped.length)
						lines.push(
							`${stripped.length} shell profile command(s) were removed for safety — an imported file cannot choose what gets executed:\n${stripped.join(', ')}`,
						)
					if (invalid.length)
						lines.push(
							`${invalid.length} value(s) were invalid and ignored:\n${invalid.join(', ')}`,
						)
					// `r.rejected` is a capped sample, so the counts above are
					// counts of what was listed. Say so rather than letting a
					// truncated list read as the complete set.
					const importTotal = Math.max(r.rejectedTotal ?? 0, r.rejected.length)
					if (importTotal > r.rejected.length)
						lines.push(
							`Only the first ${r.rejected.length} are listed; ${importTotal - r.rejected.length} more were not applied. Fix the listed ones first - the rest are usually the same mistake.`,
						)
					setNotice(`Imported, but:\n${lines.join('\n\n')}`)
				} else {
					onToast?.('Settings imported', 2800)
				}
			})
	}

	useEffect(() => {
		if (tab !== 'plugins') return
		let cancelled = false
		void termApi()
			?.pluginList()
			.then(r => {
				if (!cancelled) setPluginStatus(r.status)
			})
		return () => {
			cancelled = true
		}
	}, [tab, settings.plugins?.enabled, settings.plugins?.trusted])
	return (
		<div
			className="modal-backdrop"
			onClick={onClose}
		>
			<div
				ref={dialogRef}
				className="modal settings-modal"
				onClick={e => e.stopPropagation()}
				role="dialog"
				aria-modal="true"
				aria-labelledby="settings-title"
			>
				<div className="modal-header">
					<h2 id="settings-title">Settings</h2>
					<span className="footer-dim modal-path">
						~/.involvex-term/settings.json
					</span>
					<button
						type="button"
						className="tab-close"
						onClick={onClose}
						aria-label="Close settings"
					>
						×
					</button>
				</div>

				{showRejected && (
					<div
						className="settings-warning"
						role="status"
					>
						<div className="settings-warning-body">
							<strong>
								{rejectedCount === 1
									? '1 value in settings.json is invalid'
									: `${rejectedCount} values in settings.json are invalid`}
							</strong>{' '}
							and {rejectedCount === 1 ? 'was' : 'were'} reset to{' '}
							{rejectedCount === 1 ? 'its' : 'their'} default. Everything else
							was kept.
							<div className="settings-warning-paths">
								{rejectedPaths.slice(0, REJECTED_PATH_PREVIEW).join(', ')}
								{rejectedCount > rejectedPaths.length
									? ` and ${rejectedCount - rejectedPaths.length} more not shown`
									: rejectedPaths.length > REJECTED_PATH_PREVIEW
										? ` and ${rejectedPaths.length - REJECTED_PATH_PREVIEW} more`
										: ''}
							</div>
						</div>
						<button
							type="button"
							className="settings-warning-dismiss"
							onClick={dismissRejected}
							aria-label="Dismiss settings warning"
						>
							×
						</button>
					</div>
				)}
				{notice && (
					<div
						className="settings-warning"
						role="status"
					>
						<div className="settings-warning-body">
							<div className="settings-warning-paths settings-notice-body">
								{notice}
							</div>
						</div>
						<button
							type="button"
							className="settings-warning-dismiss"
							onClick={() => setNotice(null)}
							aria-label="Dismiss notice"
						>
							×
						</button>
					</div>
				)}

				<div className="settings-layout">
					<nav
						className="settings-nav"
						aria-label="Settings sections"
					>
						{SETTINGS_TABS.map(t => (
							<button
								key={t.id}
								type="button"
								className={tab === t.id ? 'active' : ''}
								onClick={() => setTab(t.id)}
							>
								{t.label}
							</button>
						))}
					</nav>
					<div className="settings-pane">
						{tab === 'appearance' && (
							<section>
								<h3>Theme</h3>
								<label className="wide">
									Preset{' '}
									<select
										value={
											THEME_PRESETS.find(
												p =>
													p.bg === settings.theme.bg &&
													p.fg === settings.theme.fg &&
													p.fontFamily === settings.theme.fontFamily,
											)?.id ?? ''
										}
										onChange={e => {
											const preset = THEME_PRESETS.find(
												p => p.id === e.target.value,
											)
											if (!preset) return
											set({
												theme: {
													...settings.theme,
													bg: preset.bg,
													fg: preset.fg,
													fontFamily: preset.fontFamily,
												},
											})
										}}
									>
										<option value="">Custom</option>
										{THEME_PRESETS.map(p => (
											<option
												key={p.id}
												value={p.id}
											>
												{p.name}
											</option>
										))}
									</select>
								</label>
								<label>
									Background{' '}
									<input
										type="color"
										value={settings.theme.bg}
										onChange={e =>
											set({theme: {...settings.theme, bg: e.target.value}})
										}
									/>
								</label>
								<label>
									Foreground{' '}
									<input
										type="color"
										value={settings.theme.fg}
										onChange={e =>
											set({theme: {...settings.theme, fg: e.target.value}})
										}
									/>
								</label>
								<label>
									Font size{' '}
									<input
										type="number"
										min={8}
										max={32}
										value={settings.theme.fontSize}
										onChange={e =>
											set({
												theme: {
													...settings.theme,
													fontSize: Number(e.target.value),
												},
											})
										}
									/>
								</label>
								<label className="wide">
									Font family{' '}
									<input
										type="text"
										value={settings.theme.fontFamily}
										onChange={e =>
											set({
												theme: {...settings.theme, fontFamily: e.target.value},
											})
										}
									/>
								</label>
								<label className="wide">
									Font fallback{' '}
									<input
										type="text"
										value={settings.theme.fontFallback}
										onChange={e =>
											set({
												theme: {
													...settings.theme,
													fontFallback: e.target.value,
												},
											})
										}
									/>
								</label>
							</section>
						)}
						{tab === 'terminal' && (
							<>
								<section>
									<h3>Startup</h3>
									<label className="wide">
										On launch{' '}
										<select
											value={settings.startup.mode}
											onChange={e =>
												set({
													startup: {
														...settings.startup,
														mode: e.target.value as 'session' | 'new',
													},
												})
											}
										>
											<option value="session">Restore previous session</option>
											<option value="new">New tab (profile + start dir)</option>
										</select>
									</label>
									<label className="wide">
										Startup profile{' '}
										<select
											value={settings.startup.profileId}
											onChange={e =>
												set({
													startup: {
														...settings.startup,
														profileId: e.target.value,
													},
												})
											}
										>
											<option value="">Default profile</option>
											{settings.terminal.profiles.map(p => (
												<option
													key={p.id}
													value={p.id}
												>
													{p.name}
												</option>
											))}
										</select>
									</label>
									<p className="footer-dim">
										“Restore previous session” still needs Tabs → Restore
										enabled. Startup profile applies when opening a fresh tab on
										launch.
									</p>
								</section>
							</>
						)}
						{tab === 'status' && (
							<section>
								<h3>Footer status bar</h3>
								<label>
									<input
										type="checkbox"
										checked={settings.footer.showGit}
										onChange={e =>
											set({
												footer: {...settings.footer, showGit: e.target.checked},
											})
										}
									/>{' '}
									Show Git
								</label>
								<label>
									<input
										type="checkbox"
										checked={settings.footer.showSys}
										onChange={e =>
											set({
												footer: {...settings.footer, showSys: e.target.checked},
											})
										}
									/>{' '}
									Show PC stats
								</label>
								<label>
									<input
										type="checkbox"
										checked={settings.footer.showOpencode}
										onChange={e =>
											set({
												footer: {
													...settings.footer,
													showOpencode: e.target.checked,
												},
											})
										}
									/>{' '}
									Show agent status (footer)
								</label>
								<label>
									<input
										type="checkbox"
										checked={settings.footer.showCpu}
										onChange={e =>
											set({
												footer: {...settings.footer, showCpu: e.target.checked},
											})
										}
									/>{' '}
									CPU
								</label>
								<label>
									<input
										type="checkbox"
										checked={settings.footer.showMem}
										onChange={e =>
											set({
												footer: {...settings.footer, showMem: e.target.checked},
											})
										}
									/>{' '}
									Memory
								</label>
								<label>
									<input
										type="checkbox"
										checked={settings.footer.showCwd !== false}
										onChange={e =>
											set({
												footer: {...settings.footer, showCwd: e.target.checked},
											})
										}
									/>{' '}
									Show path (CWD)
								</label>
								<label>
									Refresh (ms){' '}
									<input
										type="number"
										min={500}
										max={10000}
										step={250}
										value={settings.footer.refreshMs}
										onChange={e =>
											set({
												footer: {
													...settings.footer,
													refreshMs: Number(e.target.value),
												},
											})
										}
									/>
								</label>
								<h3>Module order</h3>
								<p className="footer-dim">
									Up/down reorders footer modules. You can also right-click the
									status bar to drag-reorder.
								</p>
								{(settings.footer.modulesOrder?.length
									? settings.footer.modulesOrder
									: FOOTER_MODULES.map(m => m.id)
								).map((id, idx, order) => {
									const label =
										FOOTER_MODULES.find(m => m.id === id)?.label ?? id
									return (
										<div
											key={id}
											className="snippet-row"
										>
											<span className="footer-dim">{label}</span>
											<button
												type="button"
												className="settings-btn"
												disabled={idx === 0}
												onClick={() => {
													const next = [...order]
													;[next[idx - 1], next[idx]] = [
														next[idx],
														next[idx - 1],
													]
													set({
														footer: {...settings.footer, modulesOrder: next},
													})
												}}
											>
												Up
											</button>
											<button
												type="button"
												className="settings-btn"
												disabled={idx === order.length - 1}
												onClick={() => {
													const next = [...order]
													;[next[idx], next[idx + 1]] = [
														next[idx + 1],
														next[idx],
													]
													set({
														footer: {...settings.footer, modulesOrder: next},
													})
												}}
											>
												Down
											</button>
										</div>
									)
								})}
							</section>
						)}
						{tab === 'hotkeys' && (
							<section>
								<h3>Hotkeys</h3>
								<p className="footer-dim">
									Takes effect on restart of menu (applied live where possible).
									Format: Ctrl+Shift+T. Pane split defaults use Shift+Alt+… — if
									that conflicts with Windows language switching, remap to
									Ctrl+Alt+D (etc.).
								</p>
								{HOTKEY_ACTIONS.map(a => (
									<label
										key={a.id}
										className="wide"
									>
										{a.label}
										<HotkeyInput
											value={settings.hotkeys[a.id] ?? ''}
											ariaLabel={a.label}
											onChange={v =>
												set({
													hotkeys: {...settings.hotkeys, [a.id]: v},
												})
											}
										/>
									</label>
								))}
							</section>
						)}
						{tab === 'terminal' && (
							<>
								<section>
									<h3>Tabs</h3>
									<label>
										<input
											type="checkbox"
											checked={settings.tabs.confirmClose}
											onChange={e =>
												set({
													tabs: {
														...settings.tabs,
														confirmClose: e.target.checked,
													},
												})
											}
										/>{' '}
										Confirm before closing last tab
									</label>
									<label>
										<input
											type="checkbox"
											checked={settings.tabs.restoreSession}
											onChange={e =>
												set({
													tabs: {
														...settings.tabs,
														restoreSession: e.target.checked,
													},
												})
											}
										/>{' '}
										Restore tabs and splits on launch
									</label>
								</section>

								<section>
									<h3>Terminal</h3>
									<label className="wide">
										Default profile{' '}
										<select
											value={settings.terminal.defaultProfileId}
											onChange={e =>
												set({
													terminal: {
														...settings.terminal,
														defaultProfileId: e.target.value,
													},
												})
											}
										>
											{settings.terminal.profiles.map(p => (
												<option
													key={p.id}
													value={p.id}
												>
													{p.name}
												</option>
											))}
										</select>
									</label>
									<label className="wide">
										Start directory{' '}
										<input
											type="text"
											placeholder="e.g. D:/repos (empty = home folder)"
											value={settings.terminal.startDir}
											onChange={e =>
												set({
													terminal: {
														...settings.terminal,
														startDir: e.target.value,
													},
												})
											}
										/>
									</label>
									<p className="footer-dim">
										Used for new tabs and when Startup is “New tab”. With
										session restore enabled, previous tab folders are restored
										instead.
									</p>
									<label>
										<input
											type="checkbox"
											checked={settings.terminal.completionBell}
											onChange={e =>
												set({
													terminal: {
														...settings.terminal,
														completionBell: e.target.checked,
													},
												})
											}
										/>{' '}
										Background pane completion toast
									</label>
									<label>
										<input
											type="checkbox"
											checked={settings.terminal.completionSpeech === true}
											onChange={e =>
												set({
													terminal: {
														...settings.terminal,
														completionSpeech: e.target.checked,
													},
												})
											}
										/>{' '}
										Speak when a background pane finishes
									</label>
									<p className="footer-dim">
										Uses the system voice (Web Speech API). Off by default —
										works with or without the toast above.
									</p>
									<label className="wide">
										<span>Custom completion sound</span>
										<input
											type="text"
											value={settings.terminal.completionSound ?? ''}
											placeholder="Optional path to .wav / .mp3 / …"
											onChange={e =>
												set({
													terminal: {
														...settings.terminal,
														completionSound: e.target.value,
													},
												})
											}
										/>
									</label>
									<div className="settings-btn-row">
										<button
											type="button"
											className="settings-btn"
											onClick={() => {
												void termApi()
													?.dialogPickAudio()
													.then(picked => {
														if (!picked) return
														set({
															terminal: {
																...settings.terminal,
																completionSound: picked,
															},
														})
													})
											}}
										>
											Browse…
										</button>
										<button
											type="button"
											className="settings-btn"
											disabled={
												!(settings.terminal.completionSound ?? '').trim()
											}
											onClick={() =>
												set({
													terminal: {
														...settings.terminal,
														completionSound: '',
													},
												})
											}
										>
											Clear
										</button>
									</div>
									<p className="footer-dim">
										Played via HTMLAudioElement when a background pane finishes.
										Invalid or missing files are ignored. Stays local (not
										Gist-synced).
									</p>
									<label>
										<input
											type="checkbox"
											checked={settings.terminal.clipboardPersist === true}
											onChange={e =>
												set({
													terminal: {
														...settings.terminal,
														clipboardPersist: e.target.checked,
													},
												})
											}
										/>{' '}
										Remember clipboard history across restarts
									</label>
									<p className="footer-dim">
										Ctrl+Shift+V cycles clips this app copied or pasted (Win+V
										stays with Windows). Persist is off by default — history can
										hold secrets.
									</p>
									<label>
										Scrollback lines{' '}
										<input
											type="number"
											min={200}
											max={50000}
											step={100}
											value={settings.terminal.scrollback}
											onChange={e =>
												set({
													terminal: {
														...settings.terminal,
														scrollback: Number(e.target.value),
													},
												})
											}
										/>
									</label>
									<label>
										<input
											type="checkbox"
											checked={settings.terminal.scrollbar}
											onChange={e =>
												set({
													terminal: {
														...settings.terminal,
														scrollbar: e.target.checked,
													},
												})
											}
										/>{' '}
										Show scrollbar
									</label>
									<label>
										<input
											type="checkbox"
											checked={settings.terminal.webgl === true}
											onChange={e =>
												set({
													terminal: {
														...settings.terminal,
														webgl: e.target.checked,
													},
												})
											}
										/>{' '}
										WebGL terminal renderer
									</label>
									<label>
										Cursor style{' '}
										<select
											value={settings.terminal.cursorStyle ?? 'block'}
											onChange={e =>
												set({
													terminal: {
														...settings.terminal,
														cursorStyle: e.target.value as CursorStyle,
													},
												})
											}
										>
											<option value="block">Block</option>
											<option value="underline">Underline</option>
											<option value="bar">Bar</option>
										</select>
									</label>
									<p className="footer-dim">
										WebGL smooths large output floods (GPU). Applies to newly
										started panes; falls back to canvas if the context is
										unavailable. New tabs use the default profile. Use ▾ next to
										+ (or the command palette) for another shell. Ctrl+click
										URLs and local paths to open them.
									</p>
								</section>

								<section>
									<h3>Shell profiles</h3>
									<p className="footer-dim">
										Add custom shells or override built-in paths. Env lines are{' '}
										<code>KEY=value</code> (one per line); they apply before
										agent env hooks.
									</p>
									<div className="settings-btn-row">
										<button
											type="button"
											className="settings-btn"
											onClick={() => {
												void termApi()
													?.settingsExportProfiles()
													.then(r => {
														if (!r.ok)
															onToast?.(r.error || 'Export failed', 4000)
														else if (r.path)
															onToast?.(`Exported profiles to ${r.path}`)
													})
											}}
										>
											Export profiles…
										</button>
										<button
											type="button"
											className="settings-btn"
											onClick={() => {
												void termApi()
													?.settingsImportProfiles()
													.then(r => {
														if (!r.ok) {
															onToast?.(r.error || 'Import failed', 4000)
															return
														}
														if (r.settings) onChange(r.settings)
														const stripped = (r.rejected ?? []).filter(p =>
															p.includes('.command'),
														)
														if (stripped.length) {
															onToast?.(
																`Imported profiles; stripped ${stripped.length} command path(s) for safety`,
																6000,
															)
														} else {
															onToast?.('Imported profiles')
														}
													})
											}}
										>
											Import profiles…
										</button>
									</div>
									{settings.terminal.profiles.map((prof, idx) => (
										<div
											key={prof.id}
											className="snippet-row"
										>
											<label>
												Name{' '}
												<input
													type="text"
													value={prof.name}
													onChange={e => {
														const profiles = [...settings.terminal.profiles]
														profiles[idx] = {...prof, name: e.target.value}
														setProfiles(profiles)
													}}
												/>
											</label>
											<label>
												Kind{' '}
												<select
													value={prof.kind}
													onChange={e => {
														const profiles = [...settings.terminal.profiles]
														profiles[idx] = {
															...prof,
															kind: e.target.value as ShellProfile['kind'],
														}
														setProfiles(profiles)
													}}
												>
													{PROFILE_KINDS.map(k => (
														<option
															key={k}
															value={k}
														>
															{k}
														</option>
													))}
												</select>
											</label>
											<label className="wide">
												Command{' '}
												<input
													type="text"
													placeholder="Optional path override"
													value={prof.command ?? ''}
													onChange={e => {
														const profiles = [...settings.terminal.profiles]
														const command = e.target.value
														profiles[idx] = {
															...prof,
															command: command || undefined,
														}
														setProfiles(profiles)
													}}
												/>
											</label>
											<label className="wide">
												Args{' '}
												<input
													type="text"
													placeholder="space-separated"
													value={(prof.args ?? []).join(' ')}
													onChange={e => {
														const profiles = [...settings.terminal.profiles]
														const raw = e.target.value.trim()
														profiles[idx] = {
															...prof,
															args: raw ? raw.split(/\s+/) : undefined,
														}
														setProfiles(profiles)
													}}
												/>
											</label>
											<label className="wide">
												Env{' '}
												<textarea
													rows={2}
													placeholder={'FOO=bar\nPATH_EXTRA=...'}
													value={envToText(prof.env)}
													onChange={e => {
														const profiles = [...settings.terminal.profiles]
														profiles[idx] = {
															...prof,
															env: textToEnv(e.target.value),
														}
														setProfiles(profiles)
													}}
												/>
											</label>
											<button
												type="button"
												className="settings-btn"
												disabled={settings.terminal.profiles.length <= 1}
												onClick={() => {
													setProfiles(
														settings.terminal.profiles.filter(
															(_, i) => i !== idx,
														),
													)
												}}
											>
												Remove
											</button>
											<button
												type="button"
												className="settings-btn"
												disabled={idx === 0}
												onClick={() => {
													const next = [...settings.terminal.profiles]
													;[next[idx - 1], next[idx]] = [
														next[idx],
														next[idx - 1],
													]
													setProfiles(next)
												}}
											>
												Up
											</button>
											<button
												type="button"
												className="settings-btn"
												disabled={idx === settings.terminal.profiles.length - 1}
												onClick={() => {
													const next = [...settings.terminal.profiles]
													;[next[idx], next[idx + 1]] = [
														next[idx + 1],
														next[idx],
													]
													setProfiles(next)
												}}
											>
												Down
											</button>
										</div>
									))}
									<button
										type="button"
										className="settings-btn"
										onClick={() => {
											const profile: ShellProfile = {
												id: `profile-${Date.now()}`,
												name: 'Custom shell',
												kind: 'custom',
												command: '',
											}
											setProfiles([...settings.terminal.profiles, profile])
										}}
									>
										Add profile
									</button>
								</section>

								<section>
									<h3>Per-project profiles</h3>
									<p className="footer-dim">
										When a new tab opens in a folder (recent dirs, CLI{' '}
										<code>-d</code>, start directory) without an explicit shell
										choice, the longest matching path picks the profile. Use
										repo roots when possible. Not synced via Gist.
									</p>
									{(settings.terminal.projectProfiles ?? []).map(
										(rule, idx) => (
											<div
												key={`${rule.path}-${idx}`}
												className="snippet-row"
											>
												<label className="wide">
													Path{' '}
													<input
														type="text"
														placeholder="/home/you/projects/my-app"
														value={rule.path}
														onChange={e => {
															const projectProfiles = [
																...settings.terminal.projectProfiles,
															]
															projectProfiles[idx] = {
																...rule,
																path: e.target.value,
															}
															set({
																terminal: {
																	...settings.terminal,
																	projectProfiles,
																},
															})
														}}
													/>
												</label>
												<label>
													Profile{' '}
													<select
														value={rule.profileId}
														onChange={e => {
															const projectProfiles = [
																...settings.terminal.projectProfiles,
															]
															projectProfiles[idx] = {
																...rule,
																profileId: e.target.value,
															}
															set({
																terminal: {
																	...settings.terminal,
																	projectProfiles,
																},
															})
														}}
													>
														{settings.terminal.profiles.map(p => (
															<option
																key={p.id}
																value={p.id}
															>
																{p.name}
															</option>
														))}
													</select>
												</label>
												<button
													type="button"
													className="settings-btn"
													onClick={() => {
														set({
															terminal: {
																...settings.terminal,
																projectProfiles:
																	settings.terminal.projectProfiles.filter(
																		(_, i) => i !== idx,
																	),
															},
														})
													}}
												>
													Remove
												</button>
											</div>
										),
									)}
									<button
										type="button"
										className="settings-btn"
										onClick={() => {
											const def = settings.terminal.defaultProfileId
											set({
												terminal: {
													...settings.terminal,
													projectProfiles: [
														...settings.terminal.projectProfiles,
														{path: '', profileId: def},
													],
												},
											})
										}}
									>
										Add mapping
									</button>
								</section>

								<section>
									<h3>Command snippets</h3>
									<p className="footer-dim">
										Appear in the command palette as “Run: …”. Written into the
										focused pane. Use palette “Add snippet: …” for built-in
										templates (Git, Bun, OpenCode, Docker).
									</p>
									{(settings.terminal.snippets ?? []).map((snip, idx) => (
										<div
											key={snip.id}
											className="snippet-row"
										>
											<label>
												Name{' '}
												<input
													type="text"
													value={snip.name}
													onChange={e => {
														const snippets = [...settings.terminal.snippets]
														snippets[idx] = {...snip, name: e.target.value}
														set({
															terminal: {...settings.terminal, snippets},
														})
													}}
												/>
											</label>
											<label className="wide">
												Command{' '}
												<input
													type="text"
													value={snip.command}
													onChange={e => {
														const snippets = [...settings.terminal.snippets]
														snippets[idx] = {...snip, command: e.target.value}
														set({
															terminal: {...settings.terminal, snippets},
														})
													}}
												/>
											</label>
											<label>
												<input
													type="checkbox"
													checked={snip.sendEnter !== false}
													onChange={e => {
														const snippets = [...settings.terminal.snippets]
														snippets[idx] = {
															...snip,
															sendEnter: e.target.checked,
														}
														set({
															terminal: {...settings.terminal, snippets},
														})
													}}
												/>{' '}
												Enter
											</label>
											<button
												type="button"
												className="settings-btn"
												onClick={() => {
													const snippets = settings.terminal.snippets.filter(
														(_, i) => i !== idx,
													)
													set({terminal: {...settings.terminal, snippets}})
												}}
											>
												Remove
											</button>
										</div>
									))}
									<button
										type="button"
										className="settings-btn"
										onClick={() => {
											const snip: CommandSnippet = {
												id: `snip-${Date.now()}`,
												name: 'New snippet',
												command: '',
												sendEnter: true,
											}
											set({
												terminal: {
													...settings.terminal,
													snippets: [
														...(settings.terminal.snippets ?? []),
														snip,
													],
												},
											})
										}}
									>
										Add snippet
									</button>
								</section>

								<section>
									<h3>Quick command buttons</h3>
									<p className="footer-dim">
										Compact buttons on the tab bar (left of the agent). Drag
										rows to reorder. Click writes the command into the focused
										pane.
									</p>
									{(settings.terminal.quickCommands ?? []).map((qc, idx) => (
										<div
											key={qc.id}
											className="snippet-row snippet-row-drag"
											draggable
											onDragStart={e => {
												e.dataTransfer.setData('text/plain', String(idx))
												e.dataTransfer.effectAllowed = 'move'
											}}
											onDragOver={e => e.preventDefault()}
											onDrop={(e: DragEvent) => {
												e.preventDefault()
												const from = Number(
													e.dataTransfer.getData('text/plain'),
												)
												if (Number.isNaN(from) || from === idx) return
												const list = [
													...(settings.terminal.quickCommands ?? []),
												]
												const [moved] = list.splice(from, 1)
												if (!moved) return
												list.splice(idx, 0, moved)
												set({
													terminal: {...settings.terminal, quickCommands: list},
												})
											}}
										>
											<span
												className="snippet-drag-handle"
												title="Drag to reorder"
												aria-hidden
											>
												⋮⋮
											</span>
											<label>
												Label{' '}
												<input
													type="text"
													maxLength={12}
													value={qc.label}
													onChange={e => {
														const quickCommands = [
															...(settings.terminal.quickCommands ?? []),
														]
														quickCommands[idx] = {...qc, label: e.target.value}
														set({
															terminal: {...settings.terminal, quickCommands},
														})
													}}
												/>
											</label>
											<label className="wide">
												Command{' '}
												<input
													type="text"
													value={qc.command}
													onChange={e => {
														const quickCommands = [
															...(settings.terminal.quickCommands ?? []),
														]
														quickCommands[idx] = {
															...qc,
															command: e.target.value,
														}
														set({
															terminal: {...settings.terminal, quickCommands},
														})
													}}
												/>
											</label>
											<label>
												<input
													type="checkbox"
													checked={qc.sendEnter !== false}
													onChange={e => {
														const quickCommands = [
															...(settings.terminal.quickCommands ?? []),
														]
														quickCommands[idx] = {
															...qc,
															sendEnter: e.target.checked,
														}
														set({
															terminal: {...settings.terminal, quickCommands},
														})
													}}
												/>{' '}
												Enter
											</label>
											<button
												type="button"
												className="settings-btn"
												onClick={() => {
													const quickCommands = (
														settings.terminal.quickCommands ?? []
													).filter((_, i) => i !== idx)
													set({terminal: {...settings.terminal, quickCommands}})
												}}
											>
												Remove
											</button>
										</div>
									))}
									<button
										type="button"
										className="settings-btn"
										onClick={() => {
											const qc: QuickCommand = {
												id: `qc-${Date.now()}`,
												label: 'cmd',
												command: '',
												sendEnter: true,
											}
											set({
												terminal: {
													...settings.terminal,
													quickCommands: [
														...(settings.terminal.quickCommands ?? []),
														qc,
													],
												},
											})
										}}
									>
										Add button
									</button>
								</section>
							</>
						)}
						{tab === 'agent' && (
							<section>
								<h3>Coding agent</h3>
								<p className="footer-dim">
									Default is OpenCode. Switch to another CLI tool — the tab-bar
									button and Ctrl+Shift+O launch the active agent. Session
									picker is OpenCode-only.
								</p>
								<label className="wide">
									Active agent
									<select
										value={settings.agent?.activeId || 'opencode'}
										onChange={e =>
											set({
												agent: {
													...(settings.agent ?? {
														activeId: 'opencode',
														tools: defaultAgentTools(),
														envHooks: {enabled: false, includeGit: true},
													}),
													activeId: e.target.value,
													tools: settings.agent?.tools?.length
														? settings.agent.tools
														: defaultAgentTools(),
												},
											})
										}
									>
										{(settings.agent?.tools?.length
											? settings.agent.tools
											: defaultAgentTools()
										).map(t => (
											<option
												key={t.id}
												value={t.id}
											>
												{t.name} ({t.label})
											</option>
										))}
									</select>
								</label>
								{(settings.agent?.tools?.length
									? settings.agent.tools
									: defaultAgentTools()
								).map((tool, idx) => (
									<div
										key={tool.id}
										className="snippet-row"
									>
										<label>
											Label{' '}
											<input
												type="text"
												maxLength={4}
												value={tool.label}
												onChange={e => {
													const tools = [
														...(settings.agent?.tools?.length
															? settings.agent.tools
															: defaultAgentTools()),
													]
													tools[idx] = {...tool, label: e.target.value}
													set({
														agent: {
															activeId: settings.agent?.activeId || 'opencode',
															tools,
															envHooks: settings.agent?.envHooks ?? {
																enabled: false,
																includeGit: true,
															},
															showPaneLabels:
																settings.agent?.showPaneLabels !== false,
														},
													})
												}}
											/>
										</label>
										<label className="wide">
											Command{' '}
											<input
												type="text"
												value={tool.command}
												onChange={e => {
													const tools = [
														...(settings.agent?.tools?.length
															? settings.agent.tools
															: defaultAgentTools()),
													]
													tools[idx] = {...tool, command: e.target.value}
													set({
														agent: {
															activeId: settings.agent?.activeId || 'opencode',
															tools,
															envHooks: settings.agent?.envHooks ?? {
																enabled: false,
																includeGit: true,
															},
															showPaneLabels:
																settings.agent?.showPaneLabels !== false,
														},
													})
												}}
											/>
										</label>
										<label className="wide">
											Continue{' '}
											<input
												type="text"
												value={tool.continueCommand ?? ''}
												placeholder="optional"
												onChange={e => {
													const tools = [
														...(settings.agent?.tools?.length
															? settings.agent.tools
															: defaultAgentTools()),
													]
													tools[idx] = {
														...tool,
														continueCommand: e.target.value || undefined,
													}
													set({
														agent: {
															activeId: settings.agent?.activeId || 'opencode',
															tools,
															envHooks: settings.agent?.envHooks ?? {
																enabled: false,
																includeGit: true,
															},
															showPaneLabels:
																settings.agent?.showPaneLabels !== false,
														},
													})
												}}
											/>
										</label>
									</div>
								))}
								<button
									type="button"
									className="settings-btn"
									onClick={() =>
										set({
											agent: {
												activeId: 'opencode',
												tools: defaultAgentTools(),
												envHooks: settings.agent?.envHooks ?? {
													enabled: false,
													includeGit: true,
												},
												showPaneLabels:
													settings.agent?.showPaneLabels !== false,
											},
										})
									}
								>
									Reset agents to defaults
								</button>

								<h3 style={{marginTop: '1.25rem'}}>Pane labels</h3>
								<p className="footer-dim">
									When an OpenCode session matches a pane (by cwd or after
									launch/continue), show the session title on the tab and a chip
									on the pane. Labels clear when the session leaves the OpenCode
									list. Busy vs idle uses recent session activity.
								</p>
								<label>
									<input
										type="checkbox"
										checked={settings.agent?.showPaneLabels !== false}
										onChange={e =>
											set({
												agent: {
													activeId: settings.agent?.activeId || 'opencode',
													tools: settings.agent?.tools?.length
														? settings.agent.tools
														: defaultAgentTools(),
													envHooks: settings.agent?.envHooks ?? {
														enabled: false,
														includeGit: true,
													},
													showPaneLabels: e.target.checked,
												},
											})
										}
									/>{' '}
									Show agent session titles on tabs and panes
								</label>

								<h3 style={{marginTop: '1.25rem'}}>Agent env hooks</h3>
								<p className="footer-dim">
									Opt-in environment variables injected into each new pane so
									OpenCode or any other agent CLI can read session context. No
									in-app chat UI — hooks only. New tabs/panes pick up changes;
									existing shells keep their spawn-time env.
								</p>
								<label>
									<input
										type="checkbox"
										checked={settings.agent?.envHooks?.enabled === true}
										onChange={e =>
											set({
												agent: {
													activeId: settings.agent?.activeId || 'opencode',
													tools: settings.agent?.tools?.length
														? settings.agent.tools
														: defaultAgentTools(),
													envHooks: {
														enabled: e.target.checked,
														includeGit:
															settings.agent?.envHooks?.includeGit !== false,
													},
													showPaneLabels:
														settings.agent?.showPaneLabels !== false,
												},
											})
										}
									/>{' '}
									Inject session env on PTY spawn
								</label>
								<label>
									<input
										type="checkbox"
										disabled={settings.agent?.envHooks?.enabled !== true}
										checked={settings.agent?.envHooks?.includeGit !== false}
										onChange={e =>
											set({
												agent: {
													activeId: settings.agent?.activeId || 'opencode',
													tools: settings.agent?.tools?.length
														? settings.agent.tools
														: defaultAgentTools(),
													envHooks: {
														enabled: settings.agent?.envHooks?.enabled === true,
														includeGit: e.target.checked,
													},
													showPaneLabels:
														settings.agent?.showPaneLabels !== false,
												},
											})
										}
									/>{' '}
									Include git context (branch, dirty, ahead/behind, remote)
								</label>
							</section>
						)}
						{tab === 'plugins' && (
							<section>
								<h3>Local plugins</h3>
								<p className="footer-dim">
									Load Node scripts from{' '}
									<code>~/.involvex-term/plugins/&lt;name&gt;/index.mjs</code>{' '}
									to add command-palette commands and status-bar text. Plugins
									run with full Node access in the main process — only enable
									ones you wrote or trust. Each plugin folder must be confirmed
									once before it loads. See the{' '}
									<a
										href="#"
										onClick={e => {
											e.preventDefault()
											void termApi()?.openExternal(
												'https://github.com/involvex/involvex-term/blob/main/PLUGINS.md',
											)
										}}
									>
										plugin API docs
									</a>
									.
								</p>
								<label className="wide">
									<span>Enable plugins</span>
									<input
										type="checkbox"
										checked={settings.plugins?.enabled === true}
										onChange={e => {
											const enabled = e.target.checked
											const trusted = settings.plugins?.trusted ?? []
											if (!enabled) {
												set({
													plugins: {
														enabled: false,
														trusted,
													},
												})
												return
											}
											void (async () => {
												const api = termApi()
												if (!api) return
												const candidates = await api.pluginDiscover()
												const pending = candidates.filter(
													c => !trusted.includes(c.name),
												)
												let nextTrusted = trusted
												if (pending.length > 0) {
													const detail = pending
														.map(p => `${p.name}\n  ${p.entry}`)
														.join('\n\n')
													const ok = await api.dialogConfirm({
														title: 'Trust plugins?',
														message: `Load ${pending.length} untrusted plugin${pending.length === 1 ? '' : 's'}? They run with full Node access in the main process.`,
														detail,
														buttons: ['Trust and enable', 'Cancel'],
													})
													if (!ok) return
													nextTrusted = [
														...trusted,
														...pending.map(p => p.name),
													]
												}
												set({
													plugins: {
														enabled: true,
														trusted: nextTrusted,
													},
												})
											})()
										}}
									/>
								</label>
								<div className="settings-btn-row">
									<button
										type="button"
										className="settings-btn"
										onClick={() => void termApi()?.pluginOpenDir()}
									>
										Open plugins folder
									</button>
									<button
										type="button"
										className="settings-btn"
										disabled={!settings.plugins?.enabled}
										onClick={() =>
											void termApi()
												?.pluginReload()
												.then(s => setPluginStatus(s))
										}
									>
										Reload plugins
									</button>
								</div>
								{pluginStatus && (
									<>
										<p className="footer-dim">
											Plugins directory: <code>{pluginStatus.dir}</code>
										</p>
										<h3>Loaded ({pluginStatus.loaded.length})</h3>
										{pluginStatus.loaded.length === 0 ? (
											<p className="footer-dim">No plugins loaded.</p>
										) : (
											<ul className="plugin-list">
												{pluginStatus.loaded.map(p => (
													<li key={p.name}>
														<strong>{p.name}</strong>
														{p.commands.length > 0 && (
															<span className="footer-dim">
																{' '}
																· {p.commands.length} command
																{p.commands.length === 1 ? '' : 's'}
															</span>
														)}
														<div className="footer-dim">
															<code>{p.entry}</code>
														</div>
													</li>
												))}
											</ul>
										)}
										{(pluginStatus.untrusted?.length ?? 0) > 0 && (
											<>
												<h3>
													Awaiting trust ({pluginStatus.untrusted.length})
												</h3>
												<ul className="plugin-list">
													{pluginStatus.untrusted.map(p => (
														<li key={p.name}>
															<strong>{p.name}</strong>
															<div className="footer-dim">
																<code>{p.entry}</code>
															</div>
															<button
																type="button"
																className="settings-btn"
																onClick={() => {
																	const trusted = [
																		...(settings.plugins?.trusted ?? []),
																		p.name,
																	]
																	set({
																		plugins: {
																			enabled:
																				settings.plugins?.enabled === true,
																			trusted,
																		},
																	})
																}}
															>
																Trust and load
															</button>
														</li>
													))}
												</ul>
											</>
										)}
										{pluginStatus.errors.length > 0 && (
											<>
												<h3>Errors</h3>
												<ul className="plugin-list plugin-list-errors">
													{pluginStatus.errors.map(e => (
														<li key={e.name}>
															<strong>{e.name}</strong>:{' '}
															<span className="footer-dim">{e.error}</span>
															{e.entry && (
																<div className="footer-dim">
																	<code>{e.entry}</code>
																</div>
															)}
														</li>
													))}
												</ul>
											</>
										)}
									</>
								)}
							</section>
						)}
						{tab === 'sync' && (
							<>
								<SyncSection
									settings={settings}
									onSyncPrefChange={patch =>
										set({
											sync: {
												includeShellMemory: patch.includeShellMemory === true,
											},
										})
									}
									onSettingsPulled={onChange}
								/>
								<section>
									<h3>Backup & updates</h3>
									<label>
										<input
											type="checkbox"
											checked={settings.window.checkUpdatesOnStartup !== false}
											onChange={e =>
												set({
													window: {
														...settings.window,
														checkUpdatesOnStartup: e.target.checked,
													},
												})
											}
										/>{' '}
										Check for updates on startup (packaged installs)
									</label>
									<div className="settings-btn-row">
										<button
											type="button"
											className="settings-btn"
											onClick={() => {
												void termApi()
													?.settingsExport()
													.then(r => {
														if (!r.ok && r.error !== 'canceled')
															onToast?.(r.error || 'Export failed', 4000)
														else if (r.ok) onToast?.('Settings exported', 2800)
													})
											}}
										>
											Export settings…
										</button>
										<button
											type="button"
											className="settings-btn"
											onClick={runImport}
										>
											Import settings…
										</button>
										<button
											type="button"
											className="settings-btn"
											onClick={() => {
												void termApi()
													?.updateCheck()
													.then(async s => {
														const st = s as {
															state: string
															version?: string
															message?: string
															currentVersion: string
														}
														if (st.state === 'available') {
															const ok = await termApi()?.dialogConfirm({
																title: 'Update available',
																message: 'Download version ' + st.version + '?',
																detail: 'Current: ' + st.currentVersion,
																buttons: ['Download', 'Later'],
															})
															if (ok) {
																const d = await termApi()?.updateDownload()
																if (
																	d &&
																	(d as {state: string}).state === 'downloaded'
																) {
																	await termApi()?.updateInstall()
																}
															}
														} else if (st.message) {
															onToast?.(st.message, 4000)
														}
													})
											}}
										>
											Check for updates…
										</button>
									</div>
								</section>
							</>
						)}
						{tab === 'window' && (
							<>
								<section>
									<h3>Window & Tray</h3>
									<label>
										<input
											type="checkbox"
											checked={settings.window.acrylic}
											onChange={e =>
												set({
													window: {
														...settings.window,
														acrylic: e.target.checked,
													},
												})
											}
										/>{' '}
										Windows 11 mica backdrop (title bar)
									</label>
									<label>
										<input
											type="checkbox"
											checked={settings.window.checkUpdatesOnStartup !== false}
											onChange={e =>
												set({
													window: {
														...settings.window,
														checkUpdatesOnStartup: e.target.checked,
													},
												})
											}
										/>{' '}
										Check for updates on startup (packaged installs)
									</label>
									<div className="settings-btn-row">
										<button
											type="button"
											className="settings-btn"
											onClick={() => {
												void termApi()
													?.settingsExport()
													.then(r => {
														if (!r.ok && r.error !== 'canceled')
															onToast?.(r.error || 'Export failed', 4000)
														else if (r.ok) onToast?.('Settings exported', 2800)
													})
											}}
										>
											Export settings…
										</button>
										<button
											type="button"
											className="settings-btn"
											onClick={runImport}
										>
											Import settings…
										</button>
										<button
											type="button"
											className="settings-btn"
											onClick={() => {
												void termApi()
													?.updateCheck()
													.then(async s => {
														const st = s as {
															state: string
															version?: string
															message?: string
															currentVersion: string
														}
														if (st.state === 'available') {
															const ok = await termApi()?.dialogConfirm({
																title: 'Update available',
																message: `Download version ${st.version}?`,
																detail: `Current: ${st.currentVersion}`,
																buttons: ['Download', 'Later'],
															})
															if (ok) {
																const d = await termApi()?.updateDownload()
																if (
																	d &&
																	(d as {state: string}).state === 'downloaded'
																) {
																	await termApi()?.updateInstall()
																}
															}
														} else if (st.message) {
															onToast?.(st.message, 4000)
														}
													})
											}}
										>
											Check for updates…
										</button>
									</div>
									<label>
										<input
											type="checkbox"
											checked={settings.tray.enabled}
											onChange={e =>
												set({
													tray: {...settings.tray, enabled: e.target.checked},
												})
											}
										/>{' '}
										Enable system tray icon
									</label>
									<label>
										<input
											type="checkbox"
											checked={settings.tray.minimizeToTray}
											onChange={e =>
												set({
													tray: {
														...settings.tray,
														minimizeToTray: e.target.checked,
													},
												})
											}
										/>{' '}
										Minimize to tray
									</label>
									<label>
										<input
											type="checkbox"
											checked={settings.tray.closeToTray}
											onChange={e =>
												set({
													tray: {
														...settings.tray,
														closeToTray: e.target.checked,
													},
												})
											}
										/>{' '}
										Close button hides to tray (quit via tray menu)
									</label>
									<p className="footer-dim">
										Window size & position restore automatically on launch.
									</p>
								</section>

								<ExplorerSection />

								<section>
									<h3>Quake dropdown (global hotkey)</h3>
									<label>
										<input
											type="checkbox"
											checked={settings.quake.enabled}
											onChange={e =>
												set({
													quake: {...settings.quake, enabled: e.target.checked},
												})
											}
										/>{' '}
										Enable (summons the terminal from any app)
									</label>
									<label className="wide">
										Hotkey
										<HotkeyInput
											value={settings.quake.hotkey}
											ariaLabel="Quake hotkey"
											onChange={v =>
												set({
													quake: {...settings.quake, hotkey: v},
												})
											}
										/>
									</label>
									<p className="footer-dim">
										Must be free globally (Windows Terminal / PowerToys often
										own Ctrl+`). Default Alt+`; if denied we try Grave / Alt /
										Win variants.
									</p>
									<label>
										Height (%)
										<input
											type="number"
											min={20}
											max={90}
											value={settings.quake.heightPercent}
											onChange={e =>
												set({
													quake: {
														...settings.quake,
														heightPercent: Number(e.target.value),
													},
												})
											}
										/>
									</label>
									<label>
										<input
											type="checkbox"
											checked={settings.quake.hideOnFocusLoss}
											onChange={e =>
												set({
													quake: {
														...settings.quake,
														hideOnFocusLoss: e.target.checked,
													},
												})
											}
										/>{' '}
										Hide when focus is lost
									</label>
									<p className="footer-dim">
										Open and close animate the window (≈180ms). When Windows
										“Show animations” is off or the app sees{' '}
										<code>prefers-reduced-motion</code>, the transition is
										instant.
									</p>
								</section>
							</>
						)}
					</div>
				</div>
			</div>
		</div>
	)
}
