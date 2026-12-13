import type {Rectangle} from 'electron'

/** Matches `--motion-base` in `src/index.css` (quake is window chrome). */
export const QUAKE_ANIM_MS = 180

export const DROPDOWN_MIN_HEIGHT = 200

export function clampHeightPercent(pct: number): number {
	return Math.min(90, Math.max(20, Math.round(pct) || 50))
}

export type WorkArea = Pick<Rectangle, 'x' | 'y' | 'width' | 'height'>

export function computeDropdownBounds(
	workArea: WorkArea,
	heightPct: number,
): Rectangle {
	const height = Math.max(
		DROPDOWN_MIN_HEIGHT,
		Math.round((workArea.height * clampHeightPercent(heightPct)) / 100),
	)
	return {
		x: workArea.x,
		y: workArea.y,
		width: workArea.width,
		height,
	}
}

/** Collapse dropdown strip at the top of the work area (focus-loss hide). */
export function collapseDropdownBounds(workArea: WorkArea): Rectangle {
	return {
		x: workArea.x,
		y: workArea.y,
		width: workArea.width,
		height: 0,
	}
}

export function easeOutCubic(t: number): number {
	const x = Math.min(1, Math.max(0, t))
	return 1 - (1 - x) ** 3
}

export function lerpRectangle(
	from: Rectangle,
	to: Rectangle,
	t: number,
): Rectangle {
	const e = easeOutCubic(t)
	return {
		x: Math.round(from.x + (to.x - from.x) * e),
		y: Math.round(from.y + (to.y - from.y) * e),
		width: Math.round(from.width + (to.width - from.width) * e),
		height: Math.round(from.height + (to.height - from.height) * e),
	}
}
