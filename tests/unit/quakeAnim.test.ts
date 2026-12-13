import {describe, expect, it} from 'bun:test'
import {
	DROPDOWN_MIN_HEIGHT,
	clampHeightPercent,
	collapseDropdownBounds,
	computeDropdownBounds,
	easeOutCubic,
	lerpRectangle,
} from '../../electron/quakeAnim.ts'

describe('quakeAnim geometry', () => {
	it('clamps height percent to 20–90', () => {
		expect(clampHeightPercent(5)).toBe(20)
		expect(clampHeightPercent(99)).toBe(90)
		expect(clampHeightPercent(50)).toBe(50)
	})

	it('computes top-docked dropdown bounds', () => {
		const area = {x: 100, y: 50, width: 1920, height: 1000}
		const b = computeDropdownBounds(area, 50)
		expect(b).toEqual({x: 100, y: 50, width: 1920, height: 500})
		expect(b.height).toBeGreaterThanOrEqual(DROPDOWN_MIN_HEIGHT)
	})

	it('enforces minimum dropdown height on small displays', () => {
		const area = {x: 0, y: 0, width: 800, height: 300}
		const b = computeDropdownBounds(area, 20)
		expect(b.height).toBe(DROPDOWN_MIN_HEIGHT)
	})

	it('collapse targets zero height at work area top', () => {
		const area = {x: 10, y: 20, width: 800, height: 600}
		expect(collapseDropdownBounds(area)).toEqual({
			x: 10,
			y: 20,
			width: 800,
			height: 0,
		})
	})
})

describe('quakeAnim easing', () => {
	it('easeOutCubic is monotonic 0→1', () => {
		expect(easeOutCubic(0)).toBe(0)
		expect(easeOutCubic(1)).toBe(1)
		expect(easeOutCubic(0.5)).toBeGreaterThan(0.4)
		expect(easeOutCubic(0.5)).toBeLessThan(0.9)
	})

	it('lerpRectangle reaches target at t=1', () => {
		const from = {x: 0, y: 0, width: 100, height: 100}
		const to = {x: 50, y: 10, width: 200, height: 40}
		expect(lerpRectangle(from, to, 1)).toEqual(to)
	})
})
