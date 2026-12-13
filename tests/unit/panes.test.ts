import {describe, expect, it} from 'bun:test'
import {
	collectLeaves,
	countLeaves,
	findLeaf,
	findNeighborPane,
	findSplitRatio,
	firstLeaf,
	insertPaneIntoTree,
	keepOnlyPane,
	layoutPanes,
	mapLeafCwd,
	normalizePaneTree,
	normalizeSessionRoot,
	removeLeaf,
	splitBoundaries,
	splitLeaf,
	splitLeafToward,
	swapPanes,
	updateSplitRatio,
	type PaneLeaf,
	type PaneNode,
	type PaneSplit,
} from '../../src/lib/panes.ts'

/**
 * Three-level tree so deep-descent behaviour is observable:
 *   s1 (horizontal 0.5)
 *     ├─ leaf p1
 *     └─ s2 (vertical 0.5)
 *          ├─ leaf p2
 *          └─ leaf p3
 */
function nested(): PaneNode {
	return normalizeSessionRoot({
		kind: 'split',
		id: 's1',
		dir: 'horizontal',
		ratio: 0.5,
		first: {kind: 'leaf', paneId: 'p1'},
		second: {
			kind: 'split',
			id: 's2',
			dir: 'vertical',
			ratio: 0.5,
			first: {kind: 'leaf', paneId: 'p2'},
			second: {kind: 'leaf', paneId: 'p3'},
		},
	})!
}

/**
 * Sibling subtrees are themselves splits, so "the untouched branch keeps its
 * object identity" is a claim that can actually fail. A sibling that is a
 * bare leaf passes through by reference under any implementation.
 *
 *   s1 (horizontal 0.5)
 *     ├─ s2 (vertical 0.5)   <- the target
 *     │    ├─ leaf p1
 *     │    └─ leaf p2
 *     └─ s3 (vertical 0.5)   <- untouched sibling
 *          ├─ leaf p3
 *          └─ leaf p4
 */
function twoSubtrees(): PaneNode {
	return normalizeSessionRoot({
		kind: 'split',
		id: 's1',
		dir: 'horizontal',
		ratio: 0.5,
		first: {
			kind: 'split',
			id: 's2',
			dir: 'vertical',
			ratio: 0.5,
			first: {kind: 'leaf', paneId: 'p1'},
			second: {kind: 'leaf', paneId: 'p2'},
		},
		second: {
			kind: 'split',
			id: 's3',
			dir: 'vertical',
			ratio: 0.5,
			first: {kind: 'leaf', paneId: 'p3'},
			second: {kind: 'leaf', paneId: 'p4'},
		},
	})!
}

function asSplit(node: PaneNode): PaneSplit {
	expect(node.kind).toBe('split')
	return node as PaneSplit
}

function asLeaf(node: PaneNode): PaneLeaf {
	expect(node.kind).toBe('leaf')
	return node as PaneLeaf
}

function newLeaf(paneId: string, cwd?: string, profileId?: string): PaneLeaf {
	return {kind: 'leaf', paneId, cwd, profileId}
}

describe('Pane tree model', () => {
	it('normalizes simple leaf session root', () => {
		const root = normalizeSessionRoot({
			kind: 'leaf',
			paneId: 'p1',
			cwd: 'C:\\repo',
		})
		expect(root).not.toBeNull()
		expect(root?.kind).toBe('leaf')
		if (root?.kind === 'leaf') {
			expect(root.paneId).toBe('p1')
			expect(root.cwd).toBe('C:\\repo')
		}
	})

	it('counts leaves correctly', () => {
		const root = normalizeSessionRoot({
			kind: 'split',
			id: 's1',
			dir: 'vertical',
			ratio: 0.5,
			first: {kind: 'leaf', paneId: 'p1'},
			second: {kind: 'leaf', paneId: 'p2'},
		})
		expect(root).not.toBeNull()
		if (root) {
			expect(countLeaves(root)).toBe(2)
		}
	})

	it('removes leaf and collapses tree', () => {
		const root = normalizeSessionRoot({
			kind: 'split',
			id: 's1',
			dir: 'horizontal',
			ratio: 0.5,
			first: {kind: 'leaf', paneId: 'p1'},
			second: {kind: 'leaf', paneId: 'p2'},
		})
		const updated = removeLeaf(root!, 'p1')
		expect(updated?.kind).toBe('leaf')
		if (updated?.kind === 'leaf') {
			expect(updated.paneId).toBe('p2')
		}
	})

	describe('normalizeSessionRoot', () => {
		it('rejects non-objects, unknown kinds, and splits missing a child', () => {
			expect(normalizeSessionRoot(null)).toBeNull()
			expect(normalizeSessionRoot('leaf')).toBeNull()
			expect(normalizeSessionRoot({kind: 'branch'})).toBeNull()
			expect(
				normalizeSessionRoot({
					kind: 'split',
					id: 's1',
					dir: 'vertical',
					ratio: 0.5,
					first: {kind: 'leaf', paneId: 'p1'},
					// second missing
				}),
			).toBeNull()
			expect(
				normalizeSessionRoot({
					kind: 'split',
					id: 's1',
					dir: 'vertical',
					ratio: 0.5,
					first: {kind: 'leaf', paneId: 'p1'},
					second: {kind: 'unknown'},
				}),
			).toBeNull()
		})

		it('regenerates duplicate pane and split ids', () => {
			const root = asSplit(
				normalizeSessionRoot({
					kind: 'split',
					id: 'dup',
					dir: 'vertical',
					ratio: 0.5,
					first: {kind: 'leaf', paneId: 'same'},
					second: {
						kind: 'split',
						id: 'dup',
						dir: 'horizontal',
						ratio: 0.4,
						first: {kind: 'leaf', paneId: 'same'},
						second: {kind: 'leaf', paneId: 'p3'},
					},
				})!,
			)

			const ids = new Set<string>()
			const walk = (n: PaneNode): void => {
				if (n.kind === 'leaf') {
					expect(n.paneId).toMatch(/^pane-|same|p3/)
					expect(ids.has(n.paneId)).toBe(false)
					ids.add(n.paneId)
					return
				}
				expect(n.id).toMatch(/^(split-|dup)/)
				expect(ids.has(n.id)).toBe(false)
				ids.add(n.id)
				walk(n.first)
				walk(n.second)
			}
			walk(root)
			expect(ids.size).toBe(5) // 2 splits + 3 leaves
			expect(asSplit(root.second).id).not.toBe(root.id)
			expect(asLeaf(root.first).paneId).not.toBe(
				asLeaf(asSplit(root.second).first).paneId,
			)
		})

		it('applies fallbackCwd and keeps profileId', () => {
			const root = asLeaf(
				normalizeSessionRoot(
					{kind: 'leaf', paneId: 'p1', cwd: '  ', profileId: 'pwsh'},
					'D:\\fallback',
				)!,
			)
			expect(root.cwd).toBe('D:\\fallback')
			expect(root.profileId).toBe('pwsh')
		})

		it('repairs bad dir and out-of-range ratio', () => {
			const root = asSplit(
				normalizeSessionRoot({
					kind: 'split',
					id: 's1',
					dir: 'diagonal',
					ratio: 1.5,
					first: {kind: 'leaf', paneId: 'p1'},
					second: {kind: 'leaf', paneId: 'p2'},
				})!,
			)
			expect(root.dir).toBe('horizontal')
			expect(root.ratio).toBe(0.5)
		})

		it('fills a missing split id', () => {
			const root = asSplit(
				normalizeSessionRoot({
					kind: 'split',
					dir: 'vertical',
					ratio: 0.5,
					first: {kind: 'leaf', paneId: 'p1'},
					second: {kind: 'leaf', paneId: 'p2'},
				})!,
			)
			expect(root.id).toMatch(/^split-/)
		})
	})

	describe('normalizePaneTree', () => {
		it('fills a missing split id and repairs dir/ratio', () => {
			const root = asSplit(
				normalizePaneTree({
					kind: 'split',
					id: '',
					dir: 'sideways' as 'horizontal',
					ratio: 0,
					first: {kind: 'leaf', paneId: 'p1'},
					second: {kind: 'leaf', paneId: 'p2'},
				}),
			)
			expect(root.id).toMatch(/^split-/)
			expect(root.dir).toBe('horizontal')
			expect(root.ratio).toBe(0.5)
		})

		it('returns a leaf unchanged', () => {
			const leaf: PaneLeaf = {kind: 'leaf', paneId: 'p1', cwd: 'C:\\x'}
			expect(normalizePaneTree(leaf)).toBe(leaf)
		})
	})

	describe('collectLeaves / firstLeaf / findLeaf', () => {
		it('matches tree order', () => {
			const root = nested()
			expect(collectLeaves(root).map(l => l.paneId)).toEqual(['p1', 'p2', 'p3'])
			expect(firstLeaf(root).paneId).toBe('p1')
			expect(findLeaf(root, 'p2')?.paneId).toBe('p2')
			expect(findLeaf(root, 'missing')).toBeNull()
		})
	})

	describe('mapLeafCwd', () => {
		it('stamps only known cwds', () => {
			const root = nested()
			const next = mapLeafCwd(
				root,
				new Map([
					['p1', 'D:\\a'],
					['p3', null],
					['p2', 'D:\\b'],
				]),
			)
			expect(findLeaf(next, 'p1')?.cwd).toBe('D:\\a')
			expect(findLeaf(next, 'p2')?.cwd).toBe('D:\\b')
			expect(findLeaf(next, 'p3')?.cwd).toBeUndefined()
		})
	})

	describe('splitLeaf / splitLeafToward', () => {
		it('wraps only the target leaf at ratio 0.5', () => {
			const tree = nested()
			const next = asSplit(
				splitLeaf(tree, 'p2', newLeaf('p4'), 'vertical', 'after'),
			)
			const s2 = asSplit(next.second)
			const wrap = asSplit(s2.first)
			expect(wrap.dir).toBe('vertical')
			expect(wrap.ratio).toBe(0.5)
			expect(asLeaf(wrap.first).paneId).toBe('p2')
			expect(asLeaf(wrap.second).paneId).toBe('p4')
			expect(asLeaf(s2.second).paneId).toBe('p3')
			expect(asLeaf(next.first).paneId).toBe('p1')
			expect(countLeaves(next)).toBe(4)
		})

		it('places the new leaf before when asked', () => {
			const tree = nested()
			const next = asSplit(
				splitLeaf(tree, 'p1', newLeaf('p4'), 'horizontal', 'before'),
			)
			const wrap = asSplit(next.first)
			expect(asLeaf(wrap.first).paneId).toBe('p4')
			expect(asLeaf(wrap.second).paneId).toBe('p1')
		})

		it('maps compass directions like Windows Terminal', () => {
			const cases = [
				{toward: 'right' as const, dir: 'vertical', newFirst: false},
				{toward: 'left' as const, dir: 'vertical', newFirst: true},
				{toward: 'down' as const, dir: 'horizontal', newFirst: false},
				{toward: 'up' as const, dir: 'horizontal', newFirst: true},
			]
			for (const {toward, dir, newFirst} of cases) {
				const wrap = asSplit(
					splitLeafToward(nested(), 'p1', newLeaf('n'), toward),
				)
				const split = asSplit(wrap.first)
				expect(split.dir).toBe(dir)
				expect(asLeaf(newFirst ? split.first : split.second).paneId).toBe('n')
				expect(asLeaf(newFirst ? split.second : split.first).paneId).toBe('p1')
			}
		})

		it('leaves structure alone when paneId is missing', () => {
			const tree = nested()
			const next = splitLeaf(tree, 'missing', newLeaf('n'), 'vertical')
			// splitLeaf always spreads ancestors, so identity is not preserved —
			// only the leaf set / layout must stay the same.
			expect(collectLeaves(next).map(l => l.paneId)).toEqual(['p1', 'p2', 'p3'])
			expect(countLeaves(next)).toBe(3)
			expect(findLeaf(next, 'n')).toBeNull()
		})
	})

	describe('removeLeaf / keepOnlyPane', () => {
		it('collapses a nested sibling into the parent slot', () => {
			const next = removeLeaf(nested(), 'p2')
			expect(asSplit(next!).second.kind).toBe('leaf')
			expect(asLeaf(asSplit(next!).second).paneId).toBe('p3')
			expect(countLeaves(next!)).toBe(2)
		})

		it('returns null for the last leaf', () => {
			expect(removeLeaf({kind: 'leaf', paneId: 'p1'}, 'p1')).toBeNull()
		})

		it('returns the same node when the id is missing', () => {
			const tree = nested()
			expect(removeLeaf(tree, 'missing')).toBe(tree)
		})

		it('keepOnlyPane returns that leaf or null', () => {
			const tree = nested()
			expect(keepOnlyPane(tree, 'p2')?.paneId).toBe('p2')
			expect(keepOnlyPane(tree, 'missing')).toBeNull()
		})
	})

	describe('findNeighborPane', () => {
		it('sees p3 to the right of p2 on the nested fixture', () => {
			expect(findNeighborPane(nested(), 'p2', 'right')).toBe('p3')
			expect(findNeighborPane(nested(), 'p3', 'left')).toBe('p2')
		})

		it('sees a downward neighbor from p1', () => {
			const down = findNeighborPane(nested(), 'p1', 'down')
			expect(down === 'p2' || down === 'p3').toBe(true)
		})

		it('returns null for a missing pane', () => {
			expect(findNeighborPane(nested(), 'missing', 'right')).toBeNull()
		})
	})

	describe('swapPanes', () => {
		it('exchanges leaf positions while keeping each paneId with its metadata', () => {
			const stamped = normalizeSessionRoot({
				kind: 'split',
				id: 's1',
				dir: 'horizontal',
				ratio: 0.5,
				first: {kind: 'leaf', paneId: 'p1'},
				second: {
					kind: 'split',
					id: 's2',
					dir: 'vertical',
					ratio: 0.5,
					first: {kind: 'leaf', paneId: 'p2', cwd: 'D:\\a', profileId: 'pwsh'},
					second: {kind: 'leaf', paneId: 'p3', cwd: 'D:\\b', profileId: 'cmd'},
				},
			})!
			const next = swapPanes(stamped, 'p2', 'p3')
			const a = findLeaf(next, 'p2')!
			const b = findLeaf(next, 'p3')!
			expect(a.cwd).toBe('D:\\a')
			expect(a.profileId).toBe('pwsh')
			expect(b.cwd).toBe('D:\\b')
			expect(b.profileId).toBe('cmd')
			// Positions exchanged: first slot of s2 should now be p3
			const s2 = asSplit(asSplit(next).second)
			expect(asLeaf(s2.first).paneId).toBe('p3')
			expect(asLeaf(s2.second).paneId).toBe('p2')
		})

		it('is a no-op for the same or a missing id', () => {
			const tree = nested()
			expect(swapPanes(tree, 'p2', 'p2')).toBe(tree)
			expect(swapPanes(tree, 'p2', 'missing')).toBe(tree)
		})
	})

	describe('layoutPanes / splitBoundaries', () => {
		it('maps horizontal then vertical geometry on nested()', () => {
			const areas = layoutPanes(nested())
			const p1 = areas.get('p1')!
			const p2 = areas.get('p2')!
			const p3 = areas.get('p3')!

			// p1 is the top half (horizontal split)
			expect(p1.rowStart).toBeLessThan(p1.rowEnd)
			expect(p1.rowEnd).toBeLessThanOrEqual(p2.rowStart)
			expect(p2.rowStart).toBe(p3.rowStart)
			expect(p2.rowEnd).toBe(p3.rowEnd)
			// p2 left of p3 (vertical split)
			expect(p2.colEnd).toBeLessThanOrEqual(p3.colStart)
		})

		it('emits one boundary per split with matching dirs', () => {
			const bounds = splitBoundaries(nested())
			expect(bounds).toHaveLength(2)
			const s1 = bounds.find(b => b.id === 's1')!
			const s2 = bounds.find(b => b.id === 's2')!
			expect(s1.dir).toBe('horizontal')
			expect(s2.dir).toBe('vertical')
			expect(s1.line).toBeGreaterThan(0)
			expect(s1.line).toBeLessThan(1)
			expect(s2.line).toBeGreaterThan(0)
			expect(s2.line).toBeLessThan(1)
		})
	})

	describe('insertPaneIntoTree', () => {
		it('wraps the existing root and keeps the moved paneId', () => {
			const cases = [
				{position: 'left' as const, dir: 'vertical', newFirst: true},
				{position: 'right' as const, dir: 'vertical', newFirst: false},
				{position: 'top' as const, dir: 'horizontal', newFirst: true},
				{position: 'bottom' as const, dir: 'horizontal', newFirst: false},
				{position: 'center' as const, dir: 'vertical', newFirst: false},
			]
			const target = nested()
			for (const {position, dir, newFirst} of cases) {
				const next = asSplit(
					insertPaneIntoTree(target, newLeaf('moved', 'D:\\m'), position),
				)
				expect(next.dir).toBe(dir)
				expect(next.ratio).toBe(0.5)
				const moved = asLeaf(newFirst ? next.first : next.second)
				const kept = newFirst ? next.second : next.first
				expect(moved.paneId).toBe('moved')
				expect(moved.cwd).toBe('D:\\m')
				// Target tree intact as the other child (no orphaned leaves)
				expect(countLeaves(kept)).toBe(3)
				expect(collectLeaves(kept).map(l => l.paneId)).toEqual([
					'p1',
					'p2',
					'p3',
				])
			}
		})
	})

	describe('updateSplitRatio', () => {
		it('sets the ratio on the target split', () => {
			const next = updateSplitRatio(nested(), 's2', 0.7)
			expect(findSplitRatio(next, 's2')).toBeCloseTo(0.7, 6)
		})

		it('leaves other splits alone', () => {
			const next = updateSplitRatio(nested(), 's2', 0.7)
			expect(findSplitRatio(next, 's1')).toBeCloseTo(0.5, 6)
		})

		it('clamps into the 0.1..0.9 range', () => {
			expect(findSplitRatio(updateSplitRatio(nested(), 's1', 5), 's1')).toBe(
				0.9,
			)
			expect(findSplitRatio(updateSplitRatio(nested(), 's1', -2), 's1')).toBe(
				0.1,
			)
		})

		it('ignores a NaN ratio instead of clamping it', () => {
			// The clamp cannot catch this: Math.max(0.1, NaN) is NaN and
			// Math.min passes it through, so one NaN ratio poisons the split
			// permanently and survives a session round-trip as null.
			const tree = nested()
			const next = updateSplitRatio(tree, 's1', Number.NaN)

			expect(findSplitRatio(next, 's1')).toBe(findSplitRatio(tree, 's1'))
			// Returning the identical node keeps the memoized PaneLayout from
			// re-rendering the whole tree for a divider drag that changed
			// nothing.
			expect(next).toBe(tree)
		})

		it('ignores infinite ratios too', () => {
			const tree = nested()
			for (const bad of [Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) {
				const next = updateSplitRatio(tree, 's1', bad)
				expect(findSplitRatio(next, 's1')).toBe(findSplitRatio(tree, 's1'))
			}
		})

		it('still applies a valid ratio after rejecting a bad one', () => {
			// One bad pointer event must not wedge the divider permanently.
			const bad = updateSplitRatio(nested(), 's1', Number.NaN)
			const good = updateSplitRatio(bad, 's1', 0.42)

			expect(findSplitRatio(good, 's1')).toBeCloseTo(0.42, 6)
		})

		it('does not let a NaN ratio into a session snapshot', () => {
			// JSON has no NaN, so it would serialise to null and fail schema
			// validation on the next launch, costing the user every tab.
			const poisoned = updateSplitRatio(nested(), 's1', Number.NaN)

			expect(JSON.stringify(poisoned)).not.toContain('null')
			expect(() =>
				normalizeSessionRoot(JSON.parse(JSON.stringify(poisoned))),
			).not.toThrow()
		})

		it('returns the identical root for an unknown splitId', () => {
			const root = nested()
			// The old implementation always rebuilt the root, so this asserted
			// identity is what keeps a divider drag from re-rendering every tab.
			expect(updateSplitRatio(root, 'nope', 0.42)).toBe(root)
		})

		it('preserves the untouched sibling subtree by identity', () => {
			const root = asSplit(twoSubtrees())
			const next = asSplit(updateSplitRatio(root, 's2', 0.7))

			// s1 is an ancestor of the edit, so it is legitimately rebuilt...
			expect(next).not.toBe(root)
			// ...but s3 is not on the path to s2 and must survive by reference.
			// The old implementation recursed into both branches and rebuilt it.
			expect(next.second).toBe(root.second)
			expect(asSplit(next.second).id).toBe('s3')
			expect(asSplit(next.second).ratio).toBeCloseTo(0.5, 6)
			expect(findSplitRatio(next, 's2')).toBeCloseTo(0.7, 6)
		})

		it('is a no-op on a leaf root', () => {
			const leaf = normalizeSessionRoot({
				kind: 'leaf',
				paneId: 'p1',
				cwd: 'C:\\repo',
			})!
			expect(updateSplitRatio(leaf, 's1', 0.3)).toBe(leaf)
		})
	})

	describe('findSplitRatio', () => {
		it('finds a nested split', () => {
			expect(findSplitRatio(nested(), 's2')).toBeCloseTo(0.5, 6)
		})

		it('returns undefined for an unknown id', () => {
			expect(findSplitRatio(nested(), 'missing')).toBeUndefined()
		})

		it('returns undefined for a leaf root', () => {
			expect(findSplitRatio({kind: 'leaf', paneId: 'p1'}, 's1')).toBeUndefined()
		})
	})
})
