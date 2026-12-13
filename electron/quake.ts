import type {BrowserWindow, Rectangle} from 'electron'
import {globalShortcut, screen} from 'electron'
import {
	QUAKE_ANIM_MS,
	type WorkArea,
	collapseDropdownBounds,
	computeDropdownBounds,
	lerpRectangle,
} from './quakeAnim.js'
import type {AppSettings} from './settingsStore.js'

// Quake-style dropdown: the single main window toggles between its normal
// bounds and a top-docked dropdown on the display containing the cursor.
// One window = one pty set, so tabs/shells survive summoning.

let quakeActive = false
let returnState: {
	bounds: Rectangle
	maximized: boolean
	visible: boolean
} | null = null
let registeredAccel: string | null = null
let lastFailKey: string | null = null
// Toggle-app hotkey registration tracking
let toggleRegisteredAccel: string | null = null

/** Set from renderer via `prefers-reduced-motion` (see accessibility IPC). */
let prefersReducedMotion = false
let animCancel: (() => void) | null = null
let animRunning = false

export function setPrefersReducedMotion(reduced: boolean): void {
	prefersReducedMotion = reduced === true
	if (prefersReducedMotion && animCancel) {
		animCancel()
		animCancel = null
	}
}

export function isQuakeAnimating(): boolean {
	return animRunning
}

export function isQuakeActive(): boolean {
	return quakeActive
}

function toAccel(hotkey: string): string {
	return hotkey
		.trim()
		.replace(/Ctrl\+/gi, 'CommandOrControl+')
		.replace(/Cmd\+/gi, 'CommandOrControl+')
		.replace(/Alt\+/gi, 'Alt+')
		.replace(/Shift\+/gi, 'Shift+')
		.replace(/Win\+/gi, 'Super+')
		.replace(/Meta\+/gi, 'Super+')
}

/** Electron + Windows often reject bare `` ` ``; try Grave / alternatives. */
function accelCandidates(primary: string): string[] {
	const base = toAccel(primary || 'Alt+`')
	const out: string[] = []
	const add = (a: string) => {
		if (a && !out.includes(a)) out.push(a)
	}
	add(base)
	// `` Ctrl+` `` → Ctrl+Grave (more reliable on Win)
	add(base.replace(/\+`$/, '+Grave'))
	add(base.replace(/\+`$/, '+Oem_3'))
	// Fallbacks if the preferred combo is stolen (Windows Terminal, etc.)
	add('Alt+`')
	add('Alt+Grave')
	add('CommandOrControl+Shift+`')
	add('CommandOrControl+Shift+Grave')
	add('Super+`')
	add('Super+Grave')
	return out
}

function workAreaForWindow(): WorkArea {
	const display = screen.getDisplayNearestPoint(screen.getCursorScreenPoint())
	return display.workArea
}

function stopAnimation(): void {
	if (animCancel) {
		animCancel()
		animCancel = null
	}
	animRunning = false
}

function shouldAnimate(): boolean {
	return !prefersReducedMotion
}

function setDropdownChrome(win: BrowserWindow, on: boolean): void {
	try {
		if (on) {
			win.setAlwaysOnTop(true)
			win.setVisibleOnAllWorkspaces(true, {skipTransformProcessType: true})
		} else {
			win.setAlwaysOnTop(false)
			win.setVisibleOnAllWorkspaces(false)
		}
	} catch {
		/* noop */
	}
}

function applyBounds(win: BrowserWindow, bounds: Rectangle): void {
	try {
		if (win.isMaximized()) win.unmaximize()
		win.setBounds(bounds)
	} catch {
		/* noop */
	}
}

function animateBounds(
	win: BrowserWindow,
	from: Rectangle,
	to: Rectangle,
	durationMs: number,
	onDone: () => void,
): void {
	stopAnimation()
	const start = performance.now()
	animRunning = true
	let timer: ReturnType<typeof setInterval> | null = null

	const finish = () => {
		if (timer) clearInterval(timer)
		timer = null
		animCancel = null
		animRunning = false
		applyBounds(win, to)
		onDone()
	}

	const cancel = () => {
		if (timer) clearInterval(timer)
		timer = null
		animCancel = null
		animRunning = false
	}

	animCancel = cancel

	if (durationMs <= 0 || !shouldAnimate()) {
		finish()
		return
	}

	const tick = () => {
		if (win.isDestroyed()) {
			cancel()
			return
		}
		const t = (performance.now() - start) / durationMs
		if (t >= 1) {
			finish()
			return
		}
		applyBounds(win, lerpRectangle(from, to, t))
	}

	tick()
	timer = setInterval(tick, 16)
}

function applyDropdownGeometry(win: BrowserWindow, heightPct: number): void {
	const area = workAreaForWindow()
	applyBounds(win, computeDropdownBounds(area, heightPct))
}

function enterQuake(win: BrowserWindow, s: AppSettings): void {
	stopAnimation()
	returnState = {
		bounds: {...win.getBounds()},
		maximized: win.isMaximized(),
		visible: win.isVisible(),
	}
	const area = workAreaForWindow()
	const target = computeDropdownBounds(area, s.quake.heightPercent)
	const from = {...win.getBounds()}
	setDropdownChrome(win, true)
	quakeActive = true
	if (!win.isVisible()) win.show()

	const after = () => {
		if (!win.isDestroyed()) win.focus()
	}

	if (!shouldAnimate()) {
		applyBounds(win, target)
		after()
		return
	}

	animateBounds(win, from, target, QUAKE_ANIM_MS, after)
}

function dismissQuake(win: BrowserWindow, hide: boolean): void {
	stopAnimation()
	const ret = returnState
	quakeActive = false
	returnState = null

	const finalizeHide = () => {
		setDropdownChrome(win, false)
		try {
			win.hide()
		} catch {
			/* noop */
		}
	}

	const finalizeRestore = () => {
		setDropdownChrome(win, false)
		if (!ret) return
		try {
			if (ret.maximized) win.maximize()
			else win.setBounds(ret.bounds)
			if (!win.isVisible()) win.show()
			win.focus()
		} catch {
			/* noop */
		}
	}

	if (hide || !ret?.visible) {
		if (!shouldAnimate() || win.isDestroyed()) {
			finalizeHide()
			return
		}
		const area = workAreaForWindow()
		const from = {...win.getBounds()}
		const to = collapseDropdownBounds(area)
		animateBounds(win, from, to, QUAKE_ANIM_MS, finalizeHide)
		return
	}

	if (!ret) {
		setDropdownChrome(win, false)
		return
	}

	if (!shouldAnimate() || win.isDestroyed()) {
		finalizeRestore()
		return
	}

	const from = {...win.getBounds()}
	const to = {...ret.bounds}
	animateBounds(win, from, to, QUAKE_ANIM_MS, finalizeRestore)
}

function toggleQuake(win: BrowserWindow, getSettings: () => AppSettings): void {
	if (quakeActive) dismissQuake(win, false)
	else enterQuake(win, getSettings())
}

export function handleQuakeBlur(
	win: BrowserWindow,
	getSettings: () => AppSettings,
): void {
	if (quakeActive && getSettings().quake.hideOnFocusLoss) {
		dismissQuake(win, true)
	}
}

export function registerQuake(
	win: BrowserWindow,
	getSettings: () => AppSettings,
): void {
	if (registeredAccel) {
		try {
			globalShortcut.unregister(registeredAccel)
		} catch {
			/* noop */
		}
		registeredAccel = null
	}
	const s = getSettings()
	if (quakeActive) {
		if (!s.quake.enabled) {
			dismissQuake(win, false)
			return
		}
		if (!animRunning) {
			try {
				applyDropdownGeometry(win, s.quake.heightPercent)
			} catch {
				/* noop */
			}
		}
	}
	if (!s.quake.enabled) {
		lastFailKey = null
		return
	}

	const wanted = s.quake.hotkey || 'Alt+`'
	const candidates = accelCandidates(wanted)
	const failKey = candidates.join('|')
	for (const accel of candidates) {
		try {
			if (globalShortcut.register(accel, () => toggleQuake(win, getSettings))) {
				registeredAccel = accel
				lastFailKey = null
				if (accel !== toAccel(wanted) && accel !== wanted) {
					console.warn(
						`[quake] "${wanted}" unavailable — using ${accel} instead`,
					)
				}
				return
			}
		} catch {
			/* try next */
		}
	}

	if (lastFailKey !== failKey) {
		lastFailKey = failKey
		console.error(
			`[quake] global shortcut denied or invalid for "${wanted}" ` +
				`(tried: ${candidates.join(', ')}). Another app may own it ` +
				`(Windows Terminal, PowerToys, …) — pick a free hotkey in Settings.`,
		)
	}
}

export function unregisterQuake(): void {
	stopAnimation()
	if (registeredAccel) {
		try {
			globalShortcut.unregister(registeredAccel)
		} catch {
			/* noop */
		}
		registeredAccel = null
	}
	quakeActive = false
	returnState = null
}

function toggleApp(win: BrowserWindow, getSettings: () => AppSettings): void {
	const hk = getSettings().hotkeys as Record<string, string>
	const wanted = hk['toggle-app'] || 'Ctrl+`'
	const toAccel = (h: string): string =>
		h
			.trim()
			.replace(/Ctrl\+/gi, 'CommandOrControl+')
			.replace(/Cmd\+/gi, 'CommandOrControl+')
			.replace(/Alt\+/gi, 'Alt+')
			.replace(/Shift\+/gi, 'Shift+')
			.replace(/Win\+/gi, 'Super+')
			.replace(/Meta\+/gi, 'Super+')

	const base = toAccel(wanted)
	const candidates = [base]
	candidates.push(base.replace(/\+`$/, '+Grave'))
	candidates.push(base.replace(/\+`$/, '+Oem_3'))
	candidates.push('Ctrl+`')

	for (const accel of candidates) {
		try {
			if (
				globalShortcut.register(accel, () => {
					if (win.isVisible()) {
						if (!win.isMaximized()) win.hide()
					} else {
						try {
							if (win.isMaximized()) win.unmaximize()
							win.show()
							win.focus()
						} catch {
							/* noop */
						}
					}
				})
			) {
				toggleRegisteredAccel = accel
				return
			}
		} catch {
			/* try next */
		}
	}
}

let toggleAccelRegistered = false

export function registerToggleApp(
	win: BrowserWindow,
	getSettings: () => AppSettings,
): void {
	if (toggleAccelRegistered) {
		if (toggleRegisteredAccel) {
			try {
				globalShortcut.unregister(toggleRegisteredAccel)
			} catch {
				/* noop */
			}
			toggleRegisteredAccel = null
		}
	}
	toggleAccelRegistered = true
	toggleApp(win, getSettings)
}

export function unregisterToggleApp(): void {
	if (toggleRegisteredAccel) {
		try {
			globalShortcut.unregister(toggleRegisteredAccel)
		} catch {
			/* noop */
		}
		toggleRegisteredAccel = null
	}
	toggleAccelRegistered = false
}
