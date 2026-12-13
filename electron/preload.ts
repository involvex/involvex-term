import {contextBridge, ipcRenderer} from 'electron'

export interface TermApi {
	ptySpawn: (args: {
		id: string
		cwd?: string
		cols: number
		rows: number
		profileId?: string
	}) => Promise<{id: string; cwd: string; shell: string}>
	ptyWrite: (id: string, data: string) => void
	ptyResize: (id: string, cols: number, rows: number) => void
	ptyKill: (id: string) => void
	ptySeedCwd: (id: string, cwd: string) => void
	onPtyData: (id: string, cb: (data: string) => void) => () => void
	onPtyExit: (id: string, cb: () => void) => () => void
	onPtyPrompt: (
		id: string,
		cb: (info: {hadOutput: boolean}) => void,
	) => () => void
	gitGet: (cwd: string) => Promise<unknown>
	gitGetDetails: (cwd: string) => Promise<unknown>
	gitBranches: (cwd: string) => Promise<unknown>
	gitCheckout: (
		cwd: string,
		branch: string,
	) => Promise<{ok: boolean; error?: string; branch?: string}>
	gitRemoteUrl: (cwd: string, remote?: string) => Promise<string | null>
	gitFetch: (cwd: string) => Promise<{ok: boolean; error?: string}>
	gitPull: (cwd: string) => Promise<{ok: boolean; error?: string}>
	gitPush: (cwd: string) => Promise<{ok: boolean; error?: string}>
	gitStash: (cwd: string) => Promise<{ok: boolean; error?: string}>
	gitStashPop: (cwd: string) => Promise<{ok: boolean; error?: string}>
	gitChanges: (cwd: string) => Promise<{
		staged: Array<{path: string; status: string; kind: string}>
		unstaged: Array<{path: string; status: string; kind: string}>
		untracked: Array<{path: string; status: string; kind: string}>
	}>
	gitDiff: (
		cwd: string,
		filePath: string,
		kind: 'staged' | 'unstaged' | 'untracked',
	) => Promise<{
		path: string
		kind: string
		text: string
		truncated: boolean
		binary: boolean
		empty: boolean
		error?: string
	}>
	gitCommits: (cwd: string) => Promise<Array<{hash: string; subject: string}>>
	onGitChanged: (
		cb: (msg: {tabId: string} & Record<string, unknown>) => void,
	) => () => void
	onGitChangedFor: (
		tabId: string,
		cb: (status: Record<string, unknown>) => void,
	) => () => void
	sysGet: () => Promise<unknown>
	onSysTick: (cb: (stats: Record<string, unknown>) => void) => () => void
	procList: () => Promise<
		Array<{
			pid: number
			name: string
			cpu: number
			mem: number
			memRssMB: number
			path: string
			parentPid?: number
			started?: string
			diskReadKBs: number
			diskWriteKBs: number
			diskTotalKBs: number
			ioSupported: boolean
		}>
	>
	procKill: (pid: number) => Promise<{ok: boolean; error?: string}>
	ptyCwd: (ids: string[]) => Promise<Array<{id: string; cwd: string | null}>>
	sessionGet: () => Promise<unknown>
	sessionSave: (state: unknown) => Promise<unknown>
	sessionSaveSync: (state: unknown) => void
	layoutsList: () => Promise<
		Array<{name: string; savedAt: number; tabCount: number}>
	>
	layoutsGet: (
		name: string,
	) => Promise<{name: string; savedAt: number; tabs: unknown[]} | null>
	layoutsSave: (
		name: string,
		tabs: unknown[],
	) => Promise<{ok: boolean; name?: string; error?: string}>
	layoutsDelete: (name: string) => Promise<{ok: boolean; error?: string}>
	clipboardWrite: (text: string) => Promise<void>
	clipboardRead: () => Promise<string>
	clipboardHasImage: () => Promise<boolean>
	memoryRecentDirs: () => Promise<string[]>
	memoryRecentCommands: () => Promise<string[]>
	memoryRecordCommand: (command: string) => Promise<void>
	memoryClipboardList: () => Promise<string[]>
	memoryClipboardPush: (text: string) => Promise<void>
	memoryClipboardCycle: () => Promise<string | null>
	settingsGet: () => Promise<{
		settings: unknown
		rejected: string[]
	}>
	settingsSet: (next: unknown) => Promise<unknown>
	onSettingsChanged: (cb: (s: unknown) => void) => () => void
	onTabAction: (cb: (action: string) => void) => () => void
	opencodeAvailable: () => Promise<boolean>
	opencodeStatus: (
		cwd?: string,
		limit?: number,
	) => Promise<{
		available: boolean
		sessionCount: number
		latest: {
			id: string
			title: string
			directory: string
			updated: number
			created: number
		} | null
		projectMatch: boolean
		sessions: Array<{
			id: string
			title: string
			directory: string
			updated: number
			created: number
		}>
		truncated: boolean
	}>
	agentWhich: (binary: string) => Promise<boolean>
	/** Mirror `prefers-reduced-motion` so main-process quake anim can skip. */
	accessibilitySetReduceMotion: (reduce: boolean) => Promise<void>
	dialogSaveText: (opts: {
		content: string
		defaultPath?: string
		title?: string
	}) => Promise<{ok: boolean; path?: string; error?: string}>
	dialogConfirm: (opts: {
		message: string
		detail?: string
		title?: string
		buttons?: [string, string]
	}) => Promise<boolean>
	dialogPickAudio: () => Promise<string | null>
	audioLocalDataUrl: (filePath: string) => Promise<string | null>
	pluginList: () => Promise<{
		commands: Array<{id: string; title: string; hint?: string}>
		statusBar: Array<{id: string; text: string; title?: string}>
		status: {
			dir: string
			enabled: boolean
			loaded: Array<{
				name: string
				commands: string[]
				dir: string
				entry: string
			}>
			untrusted: Array<{name: string; dir: string; entry: string}>
			errors: Array<{
				name: string
				error: string
				dir?: string
				entry?: string
			}>
		}
	}>
	pluginDiscover: () => Promise<
		Array<{name: string; dir: string; entry: string}>
	>
	onPluginChanged: (
		cb: (msg: {
			commands: Array<{id: string; title: string; hint?: string}>
			statusBar: Array<{id: string; text: string; title?: string}>
		}) => void,
	) => () => void
	runPluginCommand: (id: string) => Promise<boolean>
	pluginOpenDir: () => Promise<string>
	pluginReload: () => Promise<unknown>
	cliPending: () => Promise<unknown[]>
	onCliCommand: (cb: (cmd: unknown) => void) => () => void
	appInfo: () => Promise<{
		name: string
		version: string
		electron: string
		chrome: string
		node: string
		platform: string
	}>
	openExternal: (url: string) => Promise<void>
	openPath: (filePath: string) => Promise<string>
	showItemInFolder: (filePath: string) => Promise<void>
	contextMenu: (action: 'status' | 'install' | 'uninstall') => Promise<{
		supported: boolean
		installed: boolean
		exe: string | null
		roots: Array<{key: string; installed: boolean; command: string | null}>
	}>
	settingsExport: () => Promise<{ok: boolean; path?: string; error?: string}>
	settingsImport: () => Promise<{
		ok: boolean
		settings?: unknown
		rejected?: string[]
		error?: string
	}>
	settingsExportProfiles: () => Promise<{
		ok: boolean
		path?: string
		error?: string
	}>
	settingsImportProfiles: () => Promise<{
		ok: boolean
		settings?: unknown
		rejected?: string[]
		rejectedTotal?: number
		error?: string
	}>
	syncStatus: () => Promise<{
		linked: boolean
		login?: string
		gistId?: string
		gistUrl?: string
		lastSyncedAt?: number
		localUpdatedAt: number
		clientIdConfigured: boolean
	}>
	syncValidate: () => Promise<{
		state: 'signed-out' | 'valid' | 'invalid' | 'unknown'
		login?: string
		message?: string
	}>
	syncSetClientId: (clientId: string) => Promise<{
		linked: boolean
		login?: string
		gistId?: string
		gistUrl?: string
		lastSyncedAt?: number
		localUpdatedAt: number
		clientIdConfigured: boolean
	}>
	syncLoginStart: () => Promise<{
		ok: boolean
		userCode?: string
		verificationUri?: string
		verificationUriComplete?: string
		expiresIn?: number
		error?: string
	}>
	syncLoginFinish: () => Promise<{
		ok: boolean
		error?: string
		status: {
			linked: boolean
			login?: string
			gistId?: string
			gistUrl?: string
			lastSyncedAt?: number
			localUpdatedAt: number
			clientIdConfigured: boolean
		}
	}>
	syncLoginCancel: () => Promise<unknown>
	syncLogout: () => Promise<unknown>
	syncPush: (opts?: {force?: boolean}) => Promise<{
		ok: boolean
		needsConfirm?: boolean
		remoteUpdatedAt?: number
		error?: string
		status: unknown
	}>
	syncPull: () => Promise<{
		ok: boolean
		settings?: unknown
		error?: string
		status: unknown
	}>
	updateCheck: () => Promise<unknown>
	updateDownload: () => Promise<unknown>
	updateInstall: () => Promise<void>
	updateStatus: () => Promise<unknown>
	onUpdateStatus: (cb: (s: unknown) => void) => () => void
	windowToggleApp: () => void
}

function sub(channel: string, cb: (...a: never[]) => void): () => void {
	const fn = (_e: unknown, ...args: never[]) =>
		(cb as (...a: unknown[]) => void)(...args)
	ipcRenderer.on(channel, fn as never)
	return () => ipcRenderer.off(channel, fn as never)
}

const api: TermApi = {
	ptySpawn: args => ipcRenderer.invoke('pty:spawn', args),
	ptyWrite: (id, data) => ipcRenderer.send('pty:write', {id, data}),
	ptyResize: (id, cols, rows) =>
		ipcRenderer.send('pty:resize', {id, cols, rows}),
	ptyKill: id => ipcRenderer.send('pty:kill', {id}),
	ptySeedCwd: (id, cwd) => ipcRenderer.send('pty:cwd-seed', {id, cwd}),
	onPtyData: (id, cb) => sub(`pty:data-${id}`, cb as never),
	onPtyExit: (id, cb) => sub(`pty:exit-${id}`, cb as never),
	onPtyPrompt: (id, cb) => sub(`pty:prompt-${id}`, cb as never),
	gitGet: cwd => ipcRenderer.invoke('git:get', {cwd}),
	gitGetDetails: cwd => ipcRenderer.invoke('git:getDetails', {cwd}),
	gitBranches: cwd => ipcRenderer.invoke('git:branches', {cwd}),
	gitCheckout: (cwd, branch) =>
		ipcRenderer.invoke('git:checkout', {cwd, branch}),
	gitRemoteUrl: (cwd, remote) =>
		ipcRenderer.invoke('git:remoteUrl', {cwd, remote}),
	gitFetch: cwd => ipcRenderer.invoke('git:fetch', {cwd}),
	gitPull: cwd => ipcRenderer.invoke('git:pull', {cwd}),
	gitPush: cwd => ipcRenderer.invoke('git:push', {cwd}),
	gitStash: cwd => ipcRenderer.invoke('git:stash', {cwd}),
	gitStashPop: cwd => ipcRenderer.invoke('git:stashPop', {cwd}),
	gitChanges: cwd => ipcRenderer.invoke('git:changes', {cwd}),
	gitDiff: (cwd, filePath, kind) =>
		ipcRenderer.invoke('git:diff', {cwd, path: filePath, kind}),
	gitCommits: cwd => ipcRenderer.invoke('git:commits', {cwd}),
	onGitChanged: cb => sub('git:changed', cb as never),
	onGitChangedFor: (tabId, cb) => sub(`git:changed-${tabId}`, cb as never),
	sysGet: () => ipcRenderer.invoke('sys:get'),
	onSysTick: cb => sub('sys:tick', cb as never),
	procList: () => ipcRenderer.invoke('proc:list'),
	procKill: pid => ipcRenderer.invoke('proc:kill', {pid}),
	ptyCwd: ids => ipcRenderer.invoke('pty:cwd', {ids}),
	sessionGet: () => ipcRenderer.invoke('session:get'),
	sessionSave: state => ipcRenderer.invoke('session:save', state),
	sessionSaveSync: state => ipcRenderer.send('session:save', state),
	layoutsList: () => ipcRenderer.invoke('layouts:list'),
	layoutsGet: name => ipcRenderer.invoke('layouts:get', {name}),
	layoutsSave: (name, tabs) => ipcRenderer.invoke('layouts:save', {name, tabs}),
	layoutsDelete: name => ipcRenderer.invoke('layouts:delete', {name}),
	clipboardWrite: text => ipcRenderer.invoke('clipboard:write', {text}),
	clipboardRead: () => ipcRenderer.invoke('clipboard:read'),
	clipboardHasImage: () => ipcRenderer.invoke('clipboard:has-image'),
	memoryRecentDirs: () => ipcRenderer.invoke('memory:recentDirs'),
	memoryRecentCommands: () => ipcRenderer.invoke('memory:recentCommands'),
	memoryRecordCommand: command =>
		ipcRenderer.invoke('memory:recordCommand', {command}),
	memoryClipboardList: () => ipcRenderer.invoke('memory:clipboardList'),
	memoryClipboardPush: text =>
		ipcRenderer.invoke('memory:clipboardPush', {text}),
	memoryClipboardCycle: () => ipcRenderer.invoke('memory:clipboardCycle'),
	settingsGet: () => ipcRenderer.invoke('settings:get'),
	settingsSet: next => ipcRenderer.invoke('settings:set', next),
	onSettingsChanged: cb => sub('settings:changed', cb as never),
	onTabAction: cb => sub('tab:action', cb as never),
	opencodeAvailable: () => ipcRenderer.invoke('opencode:available'),
	opencodeStatus: (cwd, limit) =>
		ipcRenderer.invoke('opencode:status', {cwd, limit}),
	agentWhich: binary => ipcRenderer.invoke('agent:which', {binary}),
	accessibilitySetReduceMotion: reduce =>
		ipcRenderer.invoke('accessibility:setReduceMotion', {reduce}),
	dialogSaveText: opts => ipcRenderer.invoke('dialog:saveText', opts),
	dialogConfirm: opts => ipcRenderer.invoke('dialog:confirm', opts),
	dialogPickAudio: () => ipcRenderer.invoke('dialog:pickAudio'),
	audioLocalDataUrl: filePath =>
		ipcRenderer.invoke('audio:localDataUrl', {path: filePath}),
	pluginList: () => ipcRenderer.invoke('plugin:list'),
	pluginDiscover: () => ipcRenderer.invoke('plugin:discover'),
	onPluginChanged: cb => sub('plugin:changed', cb as never),
	runPluginCommand: id => ipcRenderer.invoke('plugin:runCommand', {id}),
	pluginOpenDir: () => ipcRenderer.invoke('plugin:openDir'),
	pluginReload: () => ipcRenderer.invoke('plugin:reload'),
	cliPending: () => ipcRenderer.invoke('cli:pending'),
	onCliCommand: cb => sub('cli:command', cb as never),
	appInfo: () => ipcRenderer.invoke('app:info'),
	openExternal: url => ipcRenderer.invoke('shell:openExternal', {url}),
	openPath: filePath => ipcRenderer.invoke('shell:openPath', {path: filePath}),
	showItemInFolder: filePath =>
		ipcRenderer.invoke('shell:showItemInFolder', {path: filePath}),
	contextMenu: action => ipcRenderer.invoke('shell:contextMenu', {action}),
	settingsExport: () => ipcRenderer.invoke('settings:export'),
	settingsImport: () => ipcRenderer.invoke('settings:import'),
	settingsExportProfiles: () => ipcRenderer.invoke('settings:exportProfiles'),
	settingsImportProfiles: () => ipcRenderer.invoke('settings:importProfiles'),
	syncStatus: () => ipcRenderer.invoke('sync:status'),
	syncValidate: () => ipcRenderer.invoke('sync:validate'),
	syncSetClientId: clientId => ipcRenderer.invoke('sync:setClientId', clientId),
	syncLoginStart: () => ipcRenderer.invoke('sync:loginStart'),
	syncLoginFinish: () => ipcRenderer.invoke('sync:loginFinish'),
	syncLoginCancel: () => ipcRenderer.invoke('sync:loginCancel'),
	syncLogout: () => ipcRenderer.invoke('sync:logout'),
	syncPush: opts => ipcRenderer.invoke('sync:push', opts),
	syncPull: () => ipcRenderer.invoke('sync:pull'),
	updateCheck: () => ipcRenderer.invoke('update:check'),
	updateDownload: () => ipcRenderer.invoke('update:download'),
	updateInstall: () => ipcRenderer.invoke('update:install'),
	updateStatus: () => ipcRenderer.invoke('update:status'),
	onUpdateStatus: cb => sub('update:status', cb as never),
	windowToggleApp: () => ipcRenderer.invoke('window:toggle-app'),
}

contextBridge.exposeInMainWorld('termApi', api)
// Do not expose raw ipcRenderer — XSS could invoke pty:write / proc:kill.
